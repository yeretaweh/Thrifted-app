import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { CookieOptions, Request, Response } from 'express';
import { AuthUser, CurrentUser, Public } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, RegisterDto, ResetPasswordDto, VerifyEmailDto } from './dto/auth.dto';
import type { ClientMeta } from './tokens.service';

export const REFRESH_COOKIE = 'taweh_rt';
const COOKIE_PATH = '/api/v1/auth';

/** Strict limit for credential endpoints, keyed by client IP. */
const AUTH_LIMIT = () => ({ default: { limit: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10), ttl: 60_000 } });

type Session = { user: unknown; accessToken: string; expiresIn: number; refresh: { token: string; expiresAt: Date; remember: boolean } };

@ApiTags('Auth')
@Controller({ path: 'auth', version: '1' })
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Public()
  @Throttle(AUTH_LIMIT())
  @Post('register')
  @ApiOperation({ summary: 'Create a buyer or seller account and sign in', description: 'Sets the httpOnly refresh cookie and returns a short-lived access token.' })
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.register(dto, meta(req));
    return this.respond(res, result);
  }

  @Public()
  @Throttle(AUTH_LIMIT())
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ summary: 'Sign in with email and password' })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.login(dto, meta(req)));
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth(REFRESH_COOKIE)
  @ApiOperation({ summary: 'Rotate the refresh cookie and get a new access token' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertSameSite(req);
    try {
      return this.respond(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE], meta(req)));
    } catch (err) {
      if ((err as { code?: string }).code !== 'REFRESH_RACE') this.clearCookie(res);
      throw err;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Sign out this device' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertSameSite(req);
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    this.clearCookie(res);
  }

  @Post('logout-all')
  @HttpCode(204)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sign out every device' })
  async logoutAll(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) res: Response) {
    await this.auth.logoutAll(user.id);
    this.clearCookie(res);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in account' })
  me(@CurrentUser() user: AuthUser) {
    return this.users.me(user.id);
  }

  @Public()
  @Throttle(AUTH_LIMIT())
  @Post('forgot-password')
  @HttpCode(202)
  @ApiOperation({ summary: 'Email a 6-digit reset code (always 202, whether or not the email exists)' })
  forgot(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto.email);
  }

  @Public()
  @Throttle(AUTH_LIMIT())
  @Post('reset-password')
  @HttpCode(204)
  @ApiOperation({ summary: 'Set a new password with the emailed code; signs out every device' })
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto);
  }

  @Post('change-password')
  @HttpCode(200)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Change password; other devices are signed out, this one gets new tokens' })
  async changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.respond(res, await this.auth.changePassword(user.id, dto, meta(req)));
  }

  @Public()
  @Throttle(AUTH_LIMIT())
  @Post('verify-email')
  @HttpCode(200)
  @ApiOperation({ summary: 'Confirm an email address with the token from the verification link' })
  verify(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @Throttle(AUTH_LIMIT())
  @Post('resend-verification')
  @HttpCode(200)
  @ApiBearerAuth()
  resend(@CurrentUser() user: AuthUser) {
    return this.auth.resendVerification(user.id);
  }

  // ── Cookie handling ─────────────────────────────────────────

  private respond<T extends Session>(res: Response, session: T) {
    const { refresh, ...body } = session;
    res.cookie(REFRESH_COOKIE, refresh.token, {
      ...this.cookieBase(),
      // "Keep me signed in" survives browser restarts; otherwise it's a session cookie.
      ...(refresh.remember ? { expires: refresh.expiresAt } : {}),
    });
    return body;
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.cookieBase());
  }

  private cookieBase(): CookieOptions {
    return { httpOnly: true, secure: this.env.COOKIE_SECURE, sameSite: 'strict', path: COOKIE_PATH };
  }

  /**
   * Cookie-authenticated endpoints reject cross-site requests. SameSite=Strict
   * already stops browsers sending the cookie; this is defence in depth.
   */
  private assertSameSite(req: Request): void {
    const origin = req.headers.origin;
    if (!origin) return;
    const allowed = new Set([...this.env.CORS_ORIGINS, new URL(this.env.API_PUBLIC_URL).origin]);
    if (!allowed.has(origin)) throw Errors.forbidden('Cross-site request blocked.', 'ORIGIN_FORBIDDEN');
  }
}

function meta(req: Request): ClientMeta {
  return { ip: req.ip, userAgent: req.headers['user-agent'] };
}
