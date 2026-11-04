import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '@prisma/client';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  /** Shop id for seller accounts. */
  sellerId: string | null;
  emailVerified: boolean;
}

export const IS_PUBLIC = 'isPublic';
export const ROLES = 'roles';
export const RAW_RESPONSE = 'rawResponse';

/** No sign-in required. A valid token is still read, so handlers can personalise. */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Restrict a route to these roles (checked after authentication). */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);

/** Skip the `{ data }` response envelope (webhooks, health checks, HTML pages). */
export const RawResponse = () => SetMetadata(RAW_RESPONSE, true);

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser | undefined => {
  return ctx.switchToHttp().getRequest().user;
});
