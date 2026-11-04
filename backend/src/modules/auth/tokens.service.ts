import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { randomUUID } from 'node:crypto';
import { hmac, randomToken, sha256 } from '../../common/crypto';
import { Errors } from '../../common/errors';
import type { AccessPayload } from '../../common/guards/jwt-auth.guard';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';

/** A second refresh with an already-rotated token inside this window is a benign race (two tabs), not theft. */
const RACE_GRACE_MS = 15_000;

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  signAccess(user: { id: string; role: string; tokenVersion: number }): { accessToken: string; expiresIn: number } {
    const payload: AccessPayload = { sub: user.id, ver: user.tokenVersion, role: user.role };
    const expiresIn = this.env.JWT_ACCESS_TTL_SECONDS;
    return { accessToken: this.jwt.sign(payload, { secret: this.env.JWT_ACCESS_SECRET, expiresIn, algorithm: 'HS256' }), expiresIn };
  }

  refreshLifetimeMs(remember: boolean): number {
    return remember ? this.env.REFRESH_TTL_DAYS * 86_400_000 : this.env.REFRESH_SHORT_TTL_HOURS * 3_600_000;
  }

  async createRefresh(userId: string, remember: boolean, meta: ClientMeta, familyId: string = randomUUID()) {
    const token = randomToken(48);
    const expiresAt = new Date(Date.now() + this.refreshLifetimeMs(remember));
    const row = await this.prisma.refreshToken.create({
      data: { userId, tokenHash: sha256(token), familyId, remember, expiresAt, ip: meta.ip, userAgent: meta.userAgent?.slice(0, 300) },
    });
    return { token, expiresAt, remember, id: row.id };
  }

  /**
   * Exchanges a refresh token for a new one (rotation). Presenting a token that
   * was already rotated away means it leaked: the whole sign-in family is revoked.
   */
  async rotate(token: string, meta: ClientMeta) {
    const current = await this.prisma.refreshToken.findUnique({ where: { tokenHash: sha256(token) } });
    if (!current || current.expiresAt < new Date()) throw Errors.unauthorized('REFRESH_INVALID', 'Your session has expired. Please sign in again.');
    if (current.revokedAt) {
      if (current.replacedBy && Date.now() - current.revokedAt.getTime() < RACE_GRACE_MS) {
        throw Errors.unauthorized('REFRESH_RACE', 'Your session was refreshed in another tab. Retry.');
      }
      await this.revokeFamily(current.familyId);
      throw Errors.unauthorized('REFRESH_REUSED', 'For your security you have been signed out. Please sign in again.');
    }
    const next = await this.createRefresh(current.userId, current.remember, meta, current.familyId);
    const claimed = await this.prisma.refreshToken.updateMany({ where: { id: current.id, revokedAt: null }, data: { revokedAt: new Date(), replacedBy: next.id } });
    if (claimed.count === 0) {
      // Lost a race with a concurrent rotation of the same token.
      await this.prisma.refreshToken.delete({ where: { id: next.id } });
      throw Errors.unauthorized('REFRESH_RACE', 'Your session was refreshed in another tab. Retry.');
    }
    return { userId: current.userId, ...next };
  }

  async revoke(token: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  /** Keyed hash for one-time codes and links (a DB leak alone can't be used to brute-force 6-digit codes offline). */
  oneTimeHash(userId: string, secret: string): string {
    return hmac('sha256', this.env.TOKEN_PEPPER, `${userId}:${secret}`);
  }
}
