import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  Injectable,
  NestMiddleware,
  createParamDecorator,
} from '@nestjs/common';

/** Tenant headers forwarded by Traefik / clients. Lower-case as Node exposes them. */
export const TENANT_HEADERS = {
  sellerId: 'x-seller-id',
  sellerSlug: 'x-seller-slug',
} as const;

export const TENANT_HEADER_NAMES = {
  sellerId: 'X-Seller-Id',
  sellerSlug: 'X-Seller-Slug',
} as const;

export interface TenantContext {
  sellerId: string;
  sellerSlug?: string;
}

export interface TenantRequest {
  headers: Record<string, string | string[] | undefined>;
  tenant?: TenantContext;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isSellerSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 63 && SLUG_RE.test(value);
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

/** Reads tenant headers without enforcing them (useful for public routes). */
export function readTenant(headers: TenantRequest['headers']): Partial<TenantContext> {
  return {
    sellerId: firstHeader(headers[TENANT_HEADERS.sellerId]),
    sellerSlug: firstHeader(headers[TENANT_HEADERS.sellerSlug]),
  };
}

/**
 * Shared middleware: attaches req.tenant when X-Seller-Id is present and valid.
 * Does not reject; use TenantGuard on routes that must be seller-scoped.
 */
@Injectable()
export class TenantMiddleware implements NestMiddleware {
  use(req: TenantRequest, _res: unknown, next: () => void): void {
    const tenant = readTenant(req.headers);
    if (tenant.sellerId && isUuid(tenant.sellerId)) {
      req.tenant = {
        sellerId: tenant.sellerId,
        sellerSlug: tenant.sellerSlug && isSellerSlug(tenant.sellerSlug) ? tenant.sellerSlug : undefined,
      };
    }
    next();
  }
}

/** Rejects requests that do not carry a valid X-Seller-Id, enforcing seller_id scoping. */
@Injectable()
export class TenantGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<TenantRequest>();
    const tenant = readTenant(req.headers);
    if (!tenant.sellerId) {
      throw new BadRequestException(`${TENANT_HEADER_NAMES.sellerId} header is required`);
    }
    if (!isUuid(tenant.sellerId)) {
      throw new BadRequestException(`${TENANT_HEADER_NAMES.sellerId} must be a UUID`);
    }
    if (tenant.sellerSlug && !isSellerSlug(tenant.sellerSlug)) {
      throw new BadRequestException(`${TENANT_HEADER_NAMES.sellerSlug} is not a valid slug`);
    }
    req.tenant = { sellerId: tenant.sellerId, sellerSlug: tenant.sellerSlug };
    return true;
  }
}

/** Parameter decorator returning the tenant resolved by TenantGuard. */
export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const req = ctx.switchToHttp().getRequest<TenantRequest>();
    if (!req.tenant) {
      throw new BadRequestException(`${TENANT_HEADER_NAMES.sellerId} header is required`);
    }
    return req.tenant;
  },
);
