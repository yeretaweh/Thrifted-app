import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma, ProductStatus, ReportStatus } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { fromApi, toApi } from '../../common/enums';
import { Errors } from '../../common/errors';
import { fromMinor, toMinor } from '../../common/money';
import { Page, skipTake } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CategoriesService } from '../catalog/categories.service';
import { productInclude, toProductDto } from '../catalog/product.mapper';
import { NotificationsService } from '../notifications/notifications.service';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import { orderInclude, toBuyerOrderDto } from '../orders/order.mapper';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AdminSearchDto, CreateCategoryDto, PromotionDto, UpdateCategoryDto } from './admin.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly categories: CategoriesService,
  ) {}

  async overview() {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const today = new Date(new Date().setHours(0, 0, 0, 0));
    const [users, listings, ordersToday, gmv, pendingPayment, openReports, failedRefunds, failedPayments] = await Promise.all([
      this.prisma.user.groupBy({ by: ['role', 'status'], _count: true }),
      this.prisma.product.groupBy({ by: ['status'], _count: true }),
      this.prisma.order.count({ where: { createdAt: { gte: today } } }),
      this.prisma.order.aggregate({ where: { confirmedAt: { gte: since }, status: { not: 'cancelled' } }, _sum: { totalMinor: true }, _count: true }),
      this.prisma.order.count({ where: { status: 'pending_payment' } }),
      this.prisma.report.count({ where: { status: { in: ['open', 'in_review'] } } }),
      this.prisma.refund.count({ where: { status: 'failed' } }),
      this.prisma.payment.count({ where: { status: 'failed', createdAt: { gte: since } } }),
    ]);
    return {
      users: users.map((u) => ({ role: u.role, status: u.status, count: u._count })),
      listings: Object.fromEntries(listings.map((l) => [l.status, l._count])),
      ordersToday,
      last30Days: { gmv: fromMinor(gmv._sum.totalMinor ?? 0), orders: gmv._count },
      pendingPayment,
      openReports,
      failedRefunds,
      failedPayments,
    };
  }

  // ── Users & sellers ─────────────────────────────────────────

  async users(q: AdminSearchDto) {
    const where: Prisma.UserWhereInput = {
      ...(q.role ? { role: q.role } : {}),
      ...(q.status === 'active' || q.status === 'suspended' ? { status: q.status } : {}),
      ...(q.q ? { OR: [{ email: { contains: q.q.toLowerCase() } }, { name: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({ where, include: { sellerProfile: true, _count: { select: { orders: true } } }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.user.count({ where }),
    ]);
    return new Page(
      rows.map((u) => ({
        id: u.id, email: u.email, name: u.name, phone: u.phone ?? '', role: u.role, status: u.status, emailVerified: !!u.emailVerifiedAt,
        createdAt: u.createdAt.toISOString(), lastLoginAt: u.lastLoginAt?.toISOString(), orders: u._count.orders,
        shop: u.sellerProfile ? { id: u.sellerProfile.id, name: u.sellerProfile.name, verified: u.sellerProfile.verified, sales: u.sellerProfile.salesCount } : undefined,
      })),
      total, q.page, q.limit,
    );
  }

  /** Suspension takes effect immediately: tokens are revoked and open sockets dropped. */
  async setUserStatus(admin: AuthUser, id: string, status: 'active' | 'suspended', reason?: string) {
    if (id === admin.id) throw Errors.badRequest('SELF_SUSPEND', 'You cannot change your own account status.');
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw Errors.notFound('User');
    if (user.role === 'admin') throw Errors.forbidden('Administrator accounts are managed outside the dashboard.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { status, ...(status === 'suspended' ? { tokenVersion: { increment: 1 } } : {}) } });
      if (status === 'suspended') await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record({ actorId: admin.id, action: `user.${status === 'suspended' ? 'suspend' : 'reactivate'}`, entityType: 'user', entityId: id, metadata: { reason: reason ?? null } }, tx);
    });
    if (status === 'suspended') this.realtime.disconnectUser(id);
    return { id, status };
  }

  async verifySeller(admin: AuthUser, sellerId: string, verified: boolean) {
    const shop = await this.prisma.sellerProfile.findUnique({ where: { id: sellerId } });
    if (!shop) throw Errors.notFound('Shop');
    await this.prisma.sellerProfile.update({ where: { id: sellerId }, data: { verified, verifiedAt: verified ? new Date() : null } });
    await this.audit.record({ actorId: admin.id, action: verified ? 'seller.verify' : 'seller.unverify', entityType: 'seller', entityId: sellerId });
    if (verified) await this.notifications.notify(shop.userId, { type: 'account', title: 'Your shop is verified', body: 'Shoppers will now see the verified badge on your shop and listings.', link: '/seller-hub/shop' });
    return { id: sellerId, verified };
  }

  // ── Listings moderation ─────────────────────────────────────

  async products(q: AdminSearchDto) {
    const where: Prisma.ProductWhereInput = {
      ...(q.status ? { status: q.status as ProductStatus } : {}),
      ...(q.q ? { OR: [{ searchText: { contains: q.q.toLowerCase() } }, { id: q.q }, { sellerId: q.q }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.product.findMany({ where, include: productInclude, orderBy: { updatedAt: 'desc' }, ...skipTake(q) }),
      this.prisma.product.count({ where }),
    ]);
    return new Page(rows.map(toProductDto), total, q.page, q.limit);
  }

  async moderateProduct(admin: AuthUser, id: string, action: 'remove' | 'restore', note?: string) {
    const p = await this.prisma.product.findUnique({ where: { id }, include: { seller: true } });
    if (!p) throw Errors.notFound('Product');
    if (action === 'restore' && p.status !== 'removed') throw Errors.conflict('NOT_REMOVED', 'Only removed listings can be restored.');
    await this.prisma.$transaction(async (tx) => {
      await tx.product.update({ where: { id }, data: action === 'remove' ? { status: 'removed', moderationNote: note ?? 'Removed by moderators' } : { status: 'paused', moderationNote: null } });
      if (action === 'remove') await tx.cartItem.deleteMany({ where: { productId: id } });
      await this.audit.record({ actorId: admin.id, action: `product.${action}`, entityType: 'product', entityId: id, metadata: { note: note ?? null } }, tx);
    });
    await this.notifications.notify(p.seller.userId, {
      type: 'product',
      title: action === 'remove' ? `Listing removed: ${p.title}` : `Listing restored: ${p.title}`,
      body: action === 'remove' ? (note ?? 'It did not meet our marketplace guidelines.') : 'It is paused — re-activate it from Seller Hub when ready.',
      link: '/seller-hub/listings',
      email: action === 'remove' ? { subject: `Your listing “${p.title}” was removed`, text: note ?? 'It did not meet our marketplace guidelines.' } : undefined,
    });
    return toProductDto(await this.prisma.product.findUniqueOrThrow({ where: { id }, include: productInclude }));
  }

  // ── Orders & transactions ───────────────────────────────────

  async orders(q: AdminSearchDto) {
    const where: Prisma.OrderWhereInput = {
      ...(q.status ? { status: fromApi<OrderStatus>(q.status) } : {}),
      ...(q.q ? { OR: [{ number: { contains: q.q.toUpperCase() } }, { contactEmail: { contains: q.q.toLowerCase() } }] } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: orderInclude, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.order.count({ where }),
    ]);
    return new Page(rows.map((o) => ({ ...toBuyerOrderDto(o), buyerId: o.buyerId })), total, q.page, q.limit);
  }

  async order(number: string) {
    const o = await this.prisma.order.findUnique({ where: { number }, include: { ...orderInclude, payments: { include: { refunds: true }, orderBy: { createdAt: 'desc' } } } });
    if (!o) throw Errors.notFound('Order');
    return {
      ...toBuyerOrderDto(o),
      buyerId: o.buyerId,
      payments: o.payments.map((p) => ({
        reference: p.reference, provider: p.provider, status: p.status, amount: fromMinor(p.amountMinor), channel: p.channel, channelDetail: p.channelDetail,
        failureReason: p.failureReason, createdAt: p.createdAt.toISOString(), paidAt: p.paidAt?.toISOString(),
        refunds: p.refunds.map((r) => ({ id: r.id, status: r.status, amount: fromMinor(r.amountMinor), reason: r.reason, createdAt: r.createdAt.toISOString() })),
      })),
    };
  }

  async cancelOrder(admin: AuthUser, number: string, reason: string) {
    const o = await this.prisma.order.findUnique({ where: { number }, select: { id: true } });
    if (!o) throw Errors.notFound('Order');
    await this.lifecycle.cancel(o.id, { kind: 'admin', id: admin.id }, reason);
    return this.order(number);
  }

  /** Retry refunds that failed at the provider. */
  async retryRefunds(admin: AuthUser, number: string) {
    const o = await this.prisma.order.findUnique({ where: { number } });
    if (!o) throw Errors.notFound('Order');
    if (o.status !== 'cancelled') throw Errors.conflict('NOT_CANCELLED', 'Only cancelled orders are refunded.');
    await this.lifecycle.refundOrder(o.id, 'Refund retried by admin');
    await this.audit.record({ actorId: admin.id, action: 'order.refund-retry', entityType: 'order', entityId: number });
    return this.order(number);
  }

  async payments(q: AdminSearchDto) {
    const where: Prisma.PaymentWhereInput = {
      ...(q.status ? { status: q.status as Prisma.PaymentWhereInput['status'] } : {}),
      ...(q.provider ? { provider: q.provider } : {}),
      ...(q.q ? { reference: { contains: q.q.toUpperCase() } } : {}),
    };
    const [rows, total, sums] = await Promise.all([
      this.prisma.payment.findMany({ where, include: { order: { select: { number: true, contactEmail: true } }, refunds: true }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.payment.count({ where }),
      this.prisma.payment.groupBy({ by: ['status'], _sum: { amountMinor: true }, _count: true }),
    ]);
    return new Page(
      rows.map((p) => ({
        reference: p.reference, order: p.order.number, email: p.order.contactEmail, provider: p.provider, status: p.status, amount: fromMinor(p.amountMinor),
        channel: p.channel, channelDetail: p.channelDetail, failureReason: p.failureReason, createdAt: p.createdAt.toISOString(), paidAt: p.paidAt?.toISOString(),
        refunds: p.refunds.map((r) => ({ status: r.status, amount: fromMinor(r.amountMinor) })),
      })),
      total, q.page, q.limit,
      { totals: Object.fromEntries(sums.map((s) => [s.status, { count: s._count, amount: fromMinor(s._sum.amountMinor ?? 0) }])) },
    );
  }

  async paymentEvents(q: AdminSearchDto) {
    const [rows, total] = await Promise.all([
      this.prisma.paymentEvent.findMany({ orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.paymentEvent.count(),
    ]);
    return new Page(rows.map((e) => ({ id: e.id, provider: e.provider, type: e.type, reference: e.reference, processedAt: e.processedAt?.toISOString(), error: e.error, createdAt: e.createdAt.toISOString() })), total, q.page, q.limit);
  }

  // ── Reports ─────────────────────────────────────────────────

  async reports(q: AdminSearchDto) {
    const where: Prisma.ReportWhereInput = q.status ? { status: fromApi<ReportStatus>(q.status) } : {};
    const [rows, total] = await Promise.all([
      this.prisma.report.findMany({ where, include: { reporter: { select: { name: true, email: true } }, handledBy: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.report.count({ where }),
    ]);
    return new Page(
      rows.map((r) => ({
        id: r.id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, details: r.details, status: toApi(r.status),
        reporter: r.reporter, handledBy: r.handledBy?.name, resolutionNote: r.resolutionNote, createdAt: r.createdAt.toISOString(), resolvedAt: r.resolvedAt?.toISOString(),
      })),
      total, q.page, q.limit,
    );
  }

  async resolveReport(admin: AuthUser, id: string, status: 'in-review' | 'resolved' | 'dismissed', note?: string) {
    const r = await this.prisma.report.findUnique({ where: { id } });
    if (!r) throw Errors.notFound('Report');
    const final = status !== 'in-review';
    const updated = await this.prisma.report.update({
      where: { id },
      data: { status: fromApi<ReportStatus>(status), resolutionNote: note, handledById: admin.id, resolvedAt: final ? new Date() : null },
    });
    await this.audit.record({ actorId: admin.id, action: `report.${status}`, entityType: 'report', entityId: id, metadata: { note: note ?? null } });
    if (final) {
      await this.notifications.notify(r.reporterId, {
        type: 'account',
        title: 'Update on your report',
        body: status === 'resolved' ? `Thanks — we took action. ${note ?? ''}`.trim() : `We reviewed your report and found no violation. ${note ?? ''}`.trim(),
        link: '/account/notifications',
      });
    }
    return { id: updated.id, status: toApi(updated.status) };
  }

  // ── Categories & promotions ─────────────────────────────────

  async createCategory(admin: AuthUser, dto: CreateCategoryDto) {
    const c = await this.categories.create({ ...dto, department: dto.department });
    await this.audit.record({ actorId: admin.id, action: 'category.create', entityType: 'category', entityId: String(c.id), metadata: { slug: c.slug } });
    return c;
  }

  async updateCategory(admin: AuthUser, id: number, dto: UpdateCategoryDto) {
    const c = await this.categories.update(id, dto);
    await this.audit.record({ actorId: admin.id, action: 'category.update', entityType: 'category', entityId: String(id), metadata: { ...dto } });
    return c;
  }

  async deleteCategory(admin: AuthUser, id: number) {
    await this.categories.remove(id);
    await this.audit.record({ actorId: admin.id, action: 'category.delete', entityType: 'category', entityId: String(id) });
  }

  async promotions() {
    const rows = await this.prisma.promotion.findMany({ orderBy: { createdAt: 'desc' } });
    return rows.map((p) => this.toPromoDto(p));
  }

  async savePromotion(admin: AuthUser, dto: PromotionDto, id?: string) {
    if (dto.type === 'percent' && (dto.value > 100 || !Number.isInteger(dto.value))) throw Errors.badRequest('PROMO_VALUE', 'Percent discounts must be a whole number from 1 to 100.');
    if (dto.startsAt && dto.endsAt && dto.endsAt <= dto.startsAt) throw Errors.badRequest('PROMO_DATES', 'The end date must be after the start date.');
    const data = {
      code: dto.code,
      description: dto.description,
      type: dto.type,
      value: dto.type === 'percent' ? dto.value : toMinor(dto.value),
      minSubtotalMinor: dto.minSubtotal != null ? toMinor(dto.minSubtotal) : null,
      maxDiscountMinor: dto.maxDiscount != null ? toMinor(dto.maxDiscount) : null,
      startsAt: dto.startsAt ?? null,
      endsAt: dto.endsAt ?? null,
      maxRedemptions: dto.maxRedemptions ?? null,
      perUserLimit: dto.perUserLimit ?? null,
      active: dto.active ?? true,
    };
    const p = id ? await this.prisma.promotion.update({ where: { id }, data }) : await this.prisma.promotion.create({ data });
    await this.audit.record({ actorId: admin.id, action: id ? 'promotion.update' : 'promotion.create', entityType: 'promotion', entityId: p.id, metadata: { code: p.code } });
    return this.toPromoDto(p);
  }

  async auditLogs(q: AdminSearchDto) {
    const [rows, total] = await Promise.all([
      this.prisma.auditLog.findMany({ include: { actor: { select: { name: true, email: true } } }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.auditLog.count(),
    ]);
    return new Page(rows.map((a) => ({ id: a.id, action: a.action, entityType: a.entityType, entityId: a.entityId, metadata: a.metadata, actor: a.actor, createdAt: a.createdAt.toISOString() })), total, q.page, q.limit);
  }

  private toPromoDto(p: Prisma.PromotionGetPayload<object>) {
    return {
      id: p.id, code: p.code, description: p.description, type: p.type, value: p.type === 'percent' ? p.value : fromMinor(p.value),
      minSubtotal: p.minSubtotalMinor !== null ? fromMinor(p.minSubtotalMinor) : undefined, maxDiscount: p.maxDiscountMinor !== null ? fromMinor(p.maxDiscountMinor) : undefined,
      startsAt: p.startsAt?.toISOString(), endsAt: p.endsAt?.toISOString(), maxRedemptions: p.maxRedemptions ?? undefined, perUserLimit: p.perUserLimit ?? undefined,
      redemptionCount: p.redemptionCount, active: p.active,
    };
  }
}
