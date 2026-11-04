import { CanActivate, ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import type { Request } from 'express';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { AuthUser, IS_PUBLIC } from '../decorators';
import { Errors } from '../errors';

export interface AccessPayload {
  sub: string;
  ver: number;
  role: string;
}

/**
 * Global authentication guard. Every route requires a valid bearer access
 * token unless marked `@Public()`. The user row is re-read on each request so
 * suspensions and password changes (tokenVersion bump) take effect at once.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()]);
    const req = ctx.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const token = bearer(req);
    if (!token) {
      if (isPublic) return true;
      throw Errors.unauthorized('AUTH_REQUIRED', 'Please sign in to continue.');
    }
    try {
      req.user = await this.authenticate(token);
    } catch (err) {
      // On public routes a stale token just means "browse as a guest".
      if (isPublic) return true;
      throw err;
    }
    return true;
  }

  async authenticate(token: string): Promise<AuthUser> {
    let payload: AccessPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessPayload>(token, { secret: this.env.JWT_ACCESS_SECRET, algorithms: ['HS256'] });
    } catch (err) {
      if (err instanceof TokenExpiredError) throw Errors.unauthorized('TOKEN_EXPIRED', 'Your session has expired. Please sign in again.');
      throw Errors.unauthorized('TOKEN_INVALID', 'Your session is not valid. Please sign in again.');
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, name: true, role: true, status: true, tokenVersion: true, emailVerifiedAt: true, sellerProfile: { select: { id: true } } },
    });
    if (!user || user.tokenVersion !== payload.ver) throw Errors.unauthorized('TOKEN_REVOKED', 'You have been signed out. Please sign in again.');
    if (user.status === 'suspended') throw Errors.forbidden('This account has been suspended. Contact support for help.', 'ACCOUNT_SUSPENDED');
    return { id: user.id, email: user.email, name: user.name, role: user.role, sellerId: user.sellerProfile?.id ?? null, emailVerified: !!user.emailVerifiedAt };
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  const [scheme, value] = h.split(' ');
  return scheme?.toLowerCase() === 'bearer' && value ? value : null;
}
