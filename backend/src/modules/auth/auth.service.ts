import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomDigits, randomToken, safeEqualHex } from '../../common/crypto';
import { Errors } from '../../common/errors';
import { slugify } from '../../common/ids';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { toMeDto, userInclude } from '../users/user.mapper';
import { ChangePasswordDto, LoginDto, RegisterDto, ResetPasswordDto } from './dto/auth.dto';
import { PasswordService } from './password.service';
import { ClientMeta, TokensService } from './tokens.service';

const RESET_TTL_MS = 15 * 60_000;
const RESET_MAX_ATTEMPTS = 5;
const VERIFY_TTL_MS = 48 * 3_600_000;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokensService,
    private readonly mail: MailService,
    private readonly realtime: RealtimeGateway,
    @Inject(ENV) private readonly env: Env,
  ) {}

  // ── Sign up / in / out ─────────────────────────────────────

  async register(dto: RegisterDto, meta: ClientMeta) {
    if (dto.role === 'seller' && !dto.shop) throw Errors.badRequest('SHOP_REQUIRED', 'Please tell us about your shop.');
    const exists = await this.prisma.user.findUnique({ where: { email: dto.email }, select: { id: true } });
    if (exists) throw Errors.conflict('EMAIL_TAKEN', 'An account with this email already exists. Try signing in instead.');
    const passwordHash = await this.passwords.hash(dto.password);

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email: dto.email,
          name: dto.name,
          phone: dto.phone,
          passwordHash,
          role: dto.role,
          ...(dto.role === 'buyer' ? { buyerProfile: { create: {} } } : {}),
        },
      });
      if (dto.role === 'seller' && dto.shop) {
        const id = await this.uniqueShopId(tx, dto.shop.name);
        await tx.sellerProfile.create({
          data: {
            id,
            userId: created.id,
            name: dto.shop.name,
            location: dto.shop.location,
            specialty: dto.shop.specialty,
            focus: dto.shop.focus,
            bio: `Welcome to ${dto.shop.name}! New listings coming soon.`,
          },
        });
      }
      return created;
    });

    const preview = await this.sendVerification(user.id, user.email, user.name);
    const session = await this.startSession(user.id, true, meta);
    return { ...session, ...(preview ? { devPreview: { verificationToken: preview } } : {}) };
  }

  async login(dto: LoginDto, meta: ClientMeta) {
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) {
      await this.passwords.burn(dto.password);
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Incorrect email or password.');
    }
    if (!(await this.passwords.verify(user.passwordHash, dto.password))) {
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Incorrect email or password.');
    }
    if (user.status === 'suspended') throw Errors.forbidden('This account has been suspended. Contact support for help.', 'ACCOUNT_SUSPENDED');
    await this.prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    return this.startSession(user.id, dto.remember ?? true, meta);
  }

  async refresh(token: string | undefined, meta: ClientMeta) {
    if (!token) throw Errors.unauthorized('REFRESH_INVALID', 'Please sign in to continue.');
    const rotated = await this.tokens.rotate(token, meta);
    const user = await this.prisma.user.findUnique({ where: { id: rotated.userId }, include: userInclude });
    if (!user || user.status === 'suspended') {
      await this.tokens.revokeAllForUser(rotated.userId);
      throw Errors.unauthorized('REFRESH_INVALID', 'Please sign in to continue.');
    }
    return { user: toMeDto(user), ...this.tokens.signAccess(user), refresh: { token: rotated.token, expiresAt: rotated.expiresAt, remember: rotated.remember } };
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.tokens.revoke(token);
  }

  /** Signs out every device: refresh tokens revoked, outstanding access tokens invalidated. */
  async logoutAll(userId: string): Promise<void> {
    await this.prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
    await this.tokens.revokeAllForUser(userId);
    this.realtime.disconnectUser(userId);
  }

  // ── Password reset ─────────────────────────────────────────

  /** Always reports success so the endpoint can't be used to discover which emails have accounts. */
  async forgotPassword(email: string): Promise<{ sent: true; devPreview?: { code: string } }> {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === 'suspended') return { sent: true };
    const code = randomDigits(6);
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.updateMany({ where: { userId: user.id, type: 'password_reset', consumedAt: null }, data: { consumedAt: new Date() } }),
      this.prisma.oneTimeToken.create({
        data: { userId: user.id, type: 'password_reset', tokenHash: this.tokens.oneTimeHash(user.id, code), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
      }),
    ]);
    const delivered = await this.mail.send({
      to: user.email,
      subject: 'Your Taweh Shops password reset code',
      text: `Hi ${user.name.split(' ')[0]},\n\nYour password reset code is ${code}. It expires in 15 minutes.\n\nIf you didn't ask to reset your password you can ignore this email.`,
    });
    return { sent: true, ...(this.devPreviewAllowed(delivered) ? { devPreview: { code } } : {}) };
  }

  async resetPassword(dto: ResetPasswordDto): Promise<void> {
    const invalid = () => Errors.badRequest('RESET_CODE_INVALID', 'This reset code is invalid. Please request a new one.');
    const user = await this.prisma.user.findUnique({ where: { email: dto.email } });
    if (!user) throw invalid();
    const token = await this.prisma.oneTimeToken.findFirst({ where: { userId: user.id, type: 'password_reset', consumedAt: null }, orderBy: { createdAt: 'desc' } });
    if (!token) throw invalid();
    if (token.expiresAt < new Date()) throw Errors.badRequest('RESET_CODE_EXPIRED', 'This code has expired. Please request a new one.');
    if (token.attempts >= RESET_MAX_ATTEMPTS) throw Errors.badRequest('RESET_CODE_LOCKED', 'Too many attempts. Please request a new code.');
    if (!safeEqualHex(this.tokens.oneTimeHash(user.id, dto.code), token.tokenHash)) {
      const updated = await this.prisma.oneTimeToken.update({ where: { id: token.id }, data: { attempts: { increment: 1 } } });
      const left = RESET_MAX_ATTEMPTS - updated.attempts;
      throw Errors.badRequest('RESET_CODE_WRONG', left > 0 ? `That code isn't right. ${left} attempt${left === 1 ? '' : 's'} left.` : 'Too many attempts. Please request a new code.');
    }
    const passwordHash = await this.passwords.hash(dto.password);
    // Consuming the code and changing the password happen together, and the
    // conditional update stops the same code being used twice concurrently.
    await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.oneTimeToken.updateMany({ where: { id: token.id, consumedAt: null }, data: { consumedAt: new Date() } });
      if (!consumed.count) throw invalid();
      await tx.user.update({
        where: { id: user.id },
        // Proving control of the inbox also verifies the email.
        data: { passwordHash, tokenVersion: { increment: 1 }, emailVerifiedAt: user.emailVerifiedAt ?? new Date() },
      });
      await tx.refreshToken.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
    });
    this.realtime.disconnectUser(user.id);
    await this.mail.send({ to: user.email, subject: 'Your Taweh Shops password was changed', text: 'Your password was just reset and every device was signed out. If this wasn’t you, contact support immediately.' });
  }

  async changePassword(userId: string, dto: ChangePasswordDto, meta: ClientMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await this.passwords.verify(user.passwordHash, dto.current))) throw Errors.badRequest('WRONG_PASSWORD', 'Your current password is incorrect.');
    if (dto.current === dto.next) throw Errors.badRequest('PASSWORD_REUSED', 'Choose a password you have not used here before.');
    const passwordHash = await this.passwords.hash(dto.next);
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash, tokenVersion: { increment: 1 } } }),
      this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    this.realtime.disconnectUser(userId);
    // This device stays signed in with fresh tokens; every other one is signed out.
    return this.startSession(userId, true, meta);
  }

  // ── Email verification ─────────────────────────────────────

  async verifyEmail(token: string): Promise<{ verified: true }> {
    const [userId, secret] = token.split('.');
    if (!userId || !secret || !/^[0-9a-f-]{36}$/.test(userId)) throw Errors.badRequest('VERIFY_TOKEN_INVALID', 'This verification link is invalid or has expired.');
    const row = await this.prisma.oneTimeToken.findFirst({
      where: { userId, type: 'email_verification', consumedAt: null, tokenHash: this.tokens.oneTimeHash(userId, secret), expiresAt: { gt: new Date() } },
    });
    if (!row) throw Errors.badRequest('VERIFY_TOKEN_INVALID', 'This verification link is invalid or has expired.');
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.update({ where: { id: row.id }, data: { consumedAt: new Date() } }),
      this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } }),
    ]);
    return { verified: true };
  }

  async resendVerification(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.emailVerifiedAt) return { sent: false, alreadyVerified: true };
    const preview = await this.sendVerification(user.id, user.email, user.name);
    return { sent: true, ...(preview ? { devPreview: { verificationToken: preview } } : {}) };
  }

  // ── Internals ───────────────────────────────────────────────

  private async startSession(userId: string, remember: boolean, meta: ClientMeta) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, include: userInclude });
    const refresh = await this.tokens.createRefresh(user.id, remember, meta);
    return { user: toMeDto(user), ...this.tokens.signAccess(user), refresh: { token: refresh.token, expiresAt: refresh.expiresAt, remember } };
  }

  /** Returns the token only when dev previews are enabled and no mail server delivered it. */
  private async sendVerification(userId: string, email: string, name: string): Promise<string | null> {
    const secret = randomToken(32);
    await this.prisma.$transaction([
      this.prisma.oneTimeToken.updateMany({ where: { userId, type: 'email_verification', consumedAt: null }, data: { consumedAt: new Date() } }),
      this.prisma.oneTimeToken.create({
        data: { userId, type: 'email_verification', tokenHash: this.tokens.oneTimeHash(userId, secret), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
      }),
    ]);
    const token = `${userId}.${secret}`;
    const delivered = await this.mail.send({
      to: email,
      subject: 'Confirm your email for Taweh Shops',
      text: `Hi ${name.split(' ')[0]},\n\nConfirm your email address to finish setting up your account:\n${this.mail.link(`/verify-email?token=${encodeURIComponent(token)}`)}\n\nThis link expires in 48 hours.`,
    });
    return this.devPreviewAllowed(delivered) ? token : null;
  }

  private devPreviewAllowed(delivered: boolean): boolean {
    return !delivered && this.env.EXPOSE_DEV_EMAIL_PREVIEW && this.env.NODE_ENV !== 'production';
  }

  private async uniqueShopId(tx: Prisma.TransactionClient, name: string): Promise<string> {
    const base = slugify(name, 40) || 'shop';
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`;
      if (!(await tx.sellerProfile.findUnique({ where: { id }, select: { id: true } }))) return id;
    }
  }
}
