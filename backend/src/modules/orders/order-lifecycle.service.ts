import { Inject, Injectable, Logger } from '@nestjs/common';
import { Payment } from '@prisma/client';
import { Errors } from '../../common/errors';
import { formatCedis } from '../../common/money';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { PAYMENT_GATEWAY, PaymentGateway } from '../payments/providers/payment-provider';
import { lockOrder, releaseStock, reserveStock } from './inventory';
import { canCancel, FullOrder, orderInclude } from './order.mapper';

export type Actor = { kind: 'buyer' | 'admin' | 'system'; id?: string };

/**
 * Order state changes that involve money or stock: confirming a paid order,
 * cancelling (restock + refund), and refunds. Each runs in one transaction
 * under a row lock on the order, so webhooks, the expiry job and user actions
 * can't interleave.
 */
@Injectable()
export class OrderLifecycleService {
  private readonly logger = new Logger(OrderLifecycleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    private readonly audit: AuditService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
  ) {}

  /**
   * Called inside the payment transaction once a payment is confirmed by the
   * provider. Returns what happened so the caller can notify / refund.
   */
  async applyPayment(tx: Tx, payment: Payment): Promise<'confirmed' | 'reinstated' | 'already-paid' | 'refund-required'> {
    await lockOrder(tx, payment.orderId);
    const order = await tx.order.findUniqueOrThrow({ where: { id: payment.orderId }, include: { items: true } });
    const now = new Date();

    if (order.paymentStatus === 'paid' || order.paymentStatus === 'refunded') {
      // A second attempt also succeeded (e.g. paid in two tabs): give that money back.
      return 'refund-required';
    }
    if (order.status === 'pending_payment') {
      await tx.order.update({ where: { id: order.id }, data: { status: 'confirmed', paymentStatus: 'paid', paidAt: now, confirmedAt: now, reservationExpiresAt: null } });
      await this.recordSales(tx, order.items);
      return 'confirmed';
    }
    if (order.status === 'cancelled' && !order.confirmedAt) {
      // Payment landed after the reservation lapsed. Reinstate if the stock is still there.
      try {
        await reserveStock(tx, order.items.filter((i) => i.variantId).map((i) => ({ variantId: i.variantId!, productId: i.productId, quantity: i.quantity, label: i.variantLabel, title: i.title })));
      } catch {
        return 'refund-required';
      }
      await tx.order.update({ where: { id: order.id }, data: { status: 'confirmed', paymentStatus: 'paid', paidAt: now, confirmedAt: now, cancelledAt: null, cancelReason: null, reservationExpiresAt: null } });
      const shipments = await tx.shipment.findMany({ where: { orderId: order.id } });
      for (const s of shipments) {
        await tx.shipment.update({ where: { id: s.id }, data: { status: 'processing' } });
        await tx.shipmentEvent.create({ data: { shipmentId: s.id, status: 'processing', note: 'Payment received — order reinstated. The seller is preparing your items.' } });
      }
      await this.recordSales(tx, order.items);
      return 'reinstated';
    }
    return order.status === 'cancelled' ? 'refund-required' : 'already-paid';
  }

  /** Buyer, admin or system (expired reservation) cancellation. Restocks, releases the promo and refunds if paid. */
  async cancel(orderId: string, actor: Actor, reason: string): Promise<FullOrder> {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, orderId);
      const o = await tx.order.findUniqueOrThrow({ where: { id: orderId }, include: { ...orderInclude, redemption: true } });
      if (actor.kind === 'buyer' && !canCancel(o)) throw Errors.conflict('CANNOT_CANCEL', 'This order has already shipped and can no longer be cancelled.');
      if (actor.kind === 'admin' && o.status === 'cancelled') throw Errors.conflict('ALREADY_CANCELLED', 'This order is already cancelled.');
      if (actor.kind === 'admin' && o.status === 'completed') throw Errors.conflict('CANNOT_CANCEL', 'Delivered orders are handled as returns, not cancellations.');
      if (actor.kind === 'system' && o.status !== 'pending_payment') return { order: o, changed: false, wasPaid: false, wasConfirmed: false };

      const now = new Date();
      const wasPaid = o.paymentStatus === 'paid';
      const note = actor.kind === 'buyer' ? `Cancelled by buyer${reason ? `: ${reason}` : ''}.` : actor.kind === 'admin' ? `Cancelled by Taweh support${reason ? `: ${reason}` : ''}.` : reason;
      await tx.order.update({
        where: { id: o.id },
        data: { status: 'cancelled', cancelledAt: now, cancelReason: reason.slice(0, 300) || null, reservationExpiresAt: null, paymentStatus: wasPaid ? 'paid' : 'voided' },
      });
      for (const s of o.shipments.filter((x) => x.status !== 'cancelled' && x.status !== 'delivered')) {
        await tx.shipment.update({ where: { id: s.id }, data: { status: 'cancelled' } });
        await tx.shipmentEvent.create({ data: { shipmentId: s.id, status: 'cancelled', note, actorId: actor.id } });
      }
      // Stock that had shipped is not automatically returned to sale.
      const shippedSellers = new Set(o.shipments.filter((s) => s.status !== 'processing').map((s) => s.sellerId));
      await releaseStock(tx, o.items.filter((i) => !shippedSellers.has(i.sellerId)));
      if (o.redemption) {
        await tx.promotionRedemption.delete({ where: { id: o.redemption.id } });
        await tx.promotion.update({ where: { id: o.redemption.promotionId }, data: { redemptionCount: { decrement: 1 } } });
      }
      for (const p of o.payments.filter((p) => p.status === 'pending')) {
        await tx.payment.update({ where: { id: p.id }, data: { status: 'abandoned', failureReason: 'Order cancelled' } });
      }
      if (o.confirmedAt) await this.reverseSales(tx, o.items);
      if (actor.kind === 'admin') await this.audit.record({ actorId: actor.id ?? null, action: 'order.cancel', entityType: 'order', entityId: o.number, metadata: { reason } }, tx);
      return { order: o, changed: true, wasPaid, wasConfirmed: !!o.confirmedAt };
    });

    if (result.changed) {
      if (result.wasPaid) await this.refundOrder(orderId, 'Order cancelled');
      await this.afterCancel(result.order, actor, result.wasConfirmed);
    }
    return this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
  }

  /** Refund every successful payment on an order. Failures are recorded for an admin to retry. */
  async refundOrder(orderId: string, reason: string): Promise<void> {
    const payments = await this.prisma.payment.findMany({ where: { orderId, status: 'success', provider: { not: 'cod' } } });
    let all = payments.length > 0;
    for (const p of payments) all = (await this.refundPayment(p, reason)) && all;
    if (all) await this.prisma.order.update({ where: { id: orderId }, data: { paymentStatus: 'refunded' } });
  }

  async refundPayment(payment: Payment, reason: string): Promise<boolean> {
    const refund = await this.prisma.refund.create({ data: { paymentId: payment.id, amountMinor: payment.amountMinor, reason } });
    try {
      const r = await this.gateway.refund({ reference: payment.reference, amountMinor: payment.amountMinor });
      await this.prisma.$transaction([
        this.prisma.refund.update({ where: { id: refund.id }, data: { status: r.status === 'processed' ? 'processed' : 'pending', providerRefundId: r.providerRefundId } }),
        this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'refunded' } }),
      ]);
      return true;
    } catch (err) {
      this.logger.error({ err, reference: payment.reference }, 'Refund failed — needs manual follow-up');
      await this.prisma.refund.update({ where: { id: refund.id }, data: { status: 'failed' } });
      return false;
    }
  }

  private async recordSales(tx: Tx, items: { sellerId: string; productId: string; quantity: number }[]): Promise<void> {
    for (const i of items) {
      await tx.sellerProfile.update({ where: { id: i.sellerId }, data: { salesCount: { increment: i.quantity } } });
      await tx.product.updateMany({ where: { id: i.productId, popularity: { lt: 99 } }, data: { popularity: { increment: 2 } } });
    }
  }

  private async reverseSales(tx: Tx, items: { sellerId: string; quantity: number }[]): Promise<void> {
    for (const i of items) await tx.sellerProfile.updateMany({ where: { id: i.sellerId, salesCount: { gte: i.quantity } }, data: { salesCount: { decrement: i.quantity } } });
  }

  private async afterCancel(o: FullOrder, actor: Actor, wasConfirmed: boolean): Promise<void> {
    const expired = actor.kind === 'system';
    await this.notifications.notify(o.buyerId, {
      type: 'order',
      title: expired ? `Order ${o.number} expired` : `Order ${o.number} was cancelled`,
      body: expired
        ? 'We didn’t receive payment in time, so the items were released. You can order them again if they’re still available.'
        : o.paymentStatus === 'paid'
          ? `Your refund of ${formatCedis(o.totalMinor)} has been requested.`
          : 'You have not been charged.',
      link: `/account/orders/${o.number}`,
      email: expired ? undefined : { subject: `Order ${o.number} cancelled`, text: `Your order ${o.number} has been cancelled.` },
    });
    this.realtime.emitToUser(o.buyerId, 'order:updated', { id: o.number });
    if (!wasConfirmed) return;
    const sellers = await this.prisma.sellerProfile.findMany({ where: { id: { in: o.shipments.map((s) => s.sellerId) } }, select: { userId: true } });
    await this.notifications.notifyMany(
      sellers.map((s) => s.userId),
      {
        type: 'order',
        title: `Order ${o.number} was cancelled`,
        body: actor.kind === 'buyer' ? 'The buyer cancelled before dispatch. Stock has been returned to your listings.' : 'Taweh support cancelled this order. Stock has been returned to your listings.',
        link: '/seller-hub/orders',
      },
    );
    for (const s of sellers) this.realtime.emitToUser(s.userId, 'order:updated', { id: o.number });
  }
}
