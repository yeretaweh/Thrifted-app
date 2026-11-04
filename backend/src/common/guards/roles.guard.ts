import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import { AuthUser, ROLES } from '../decorators';
import { Errors } from '../errors';

const MESSAGES: Record<Role, string> = {
  buyer: 'This is only available to buyer accounts.',
  seller: 'This is only available to seller accounts.',
  admin: 'This is only available to administrators.',
};

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    if (ctx.getType() !== 'http') return true;
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES, [ctx.getHandler(), ctx.getClass()]);
    if (!roles?.length) return true;
    const user: AuthUser | undefined = ctx.switchToHttp().getRequest().user;
    if (!user) throw Errors.unauthorized('AUTH_REQUIRED', 'Please sign in to continue.');
    if (!roles.includes(user.role)) throw Errors.forbidden(MESSAGES[roles[0]], 'ROLE_FORBIDDEN');
    return true;
  }
}
