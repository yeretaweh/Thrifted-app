import { Inject, Injectable, Logger } from '@nestjs/common';
import { Payment, Prisma } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { paymentReference } from '../../common/ids';
import { formatCedis } from '../../common/money';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { OrderLifecycleService } from '../orders/order-lifecycle.service';
import { lockOrder } from '../orders/inventory';
import { orderInclude, toBuyerOrderDto } from '../orders/order.mapper';
import { PAYMENT_GATEWAY, PaymentGateway, VerifyResult } from './providers/payment-provider';

/** A delivery still being processed by another request is treated as a duplicate for this long. */
const IN_FLIGHT_MS = 60_000;

/**
 * Payment attempts, verification and webhooks. An order is only ever marked
 * paid after the provider itself confirms the transaction (server-to-server
 * verify), with the amount and currency checked against what we charged —
 * never because a browser said so.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
    @Inject(PAYMENT_GATEWAY) readonly gateway: PaymentGateway,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Starts a payment attempt for an unpaid order and returns the hosted checkout URL. */
  async initialize(orderId: string, buyerEmail: string) {
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId } });
    if (order.paymentMethod === 'cod') throw Errors.badRequest('PAYMENT_NOT_REQUIRED', 'This order is paid on delivery.');
    if (order.status !== 'pending_payment') throw Errors.conflict('ORDER_NOT_PAYABLE', order.paymentStatus === 'paid' ? 'This order is already paid.' : 'This order can no longer be paid.');
    if (!order.reservationExpiresAt || order.reservationExpiresAt < new Date()) throw Errors.conflict('RESERVATION_EXPIRED', 'The time to pay for this order has run out.');

    const payment = await this.prisma.payment.create({
      data: { orderId, provider: this.gateway.name, reference: paymentReference(order.number), amountMinor: order.totalMinor, currency: order.currency },
    });
    try {
      const callback = new URL('/checkout/complete', this.env.APP_PUBLIC_URL);
      callback.searchParams.set('order', order.number);
      const init = await this.gateway.initialize({
        reference: payment.reference,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        email: buyerEmail,
        channels: order.paymentMethod === 'momo' ? ['mobile_money'] : ['card'],
        callbackUrl: callback.toString(),
        metadata: { orderNumber: order.number, orderId: order.id },
      });
      await this.prisma.payment.update({ where: { id: payment.id }, data: { authorizationUrl: init.authorizationUrl, accessCode: init.accessCode } });
      await this.prisma.order.update({ where: { id: orderId }, data: { paymentStatus: 'pending' } });
      return { reference: payment.reference, authorizationUrl: init.authorizationUrl, provider: this.gateway.name };
    } catch (err) {
      await this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'failed', failureReason: 'Initialisation failed' } });
      throw err;
    }
  }

  async initializeForBuyer(user: AuthUser, orderNumber: string) {
    const order = await this.prisma.order.findFirst({ where: { number: orderNumber, buyerId: user.id } });
    if (!order) throw Errors.notFound('Order');
    return this.initialize(order.id, user.email);
  }

  /** Callback page: the buyer is back from the hosted checkout. Re-check with the provider. */
  async verifyForBuyer(user: AuthUser, reference: string) {
    const payment = await this.prisma.payment.findUnique({ where: { reference }, include: { order: true } });
    if (!payment || payment.order.buyerId !== user.id) throw Errors.notFound('Payment');
    // Also re-check attempts the expiry job abandoned: the shopper may have paid at the last second.
    if (payment.status === 'pending' || payment.status === 'abandoned') await this.reconcile(payment);
    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: payment.orderId }, include: orderInclude });
    const fresh = order.payments.find((p) => p.reference === reference)!;
    return { reference, status: fresh.status, message: fresh.failureReason ?? undefined, order: toBuyerOrderDto(order) };
  }

  /** Ask the provider for the truth about a payment and apply it. Idempotent. */
  async reconcile(payment: Payment): Promise<void> {
    let result: VerifyResult;
    try {
      result = await this.gateway.verify(payment.reference);
    } catch (err) {
      this.logger.warn({ err, reference: payment.reference }, 'Verification failed; will retry on the next webhook or sweep');
      return;
    }
    if (result.status === 'success') await this.confirm(payment.reference, result);
    else if (result.status === 'failed' || result.status === 'abandoned' || result.status === 'reversed') await this.fail(payment.reference, result);
  }

  // ── Webhooks ────────────────────────────────────────────────

  async handleWebhook(rawBody: Buffer | undefined, signature: string | undefined): Promise<{ received: true; duplicate?: boolean }> {
    if (!rawBody?.length || !this.gateway.verifySignature(rawBody, signature)) throw Errors.unauthorized('SIGNATURE_INVALID', 'Invalid webhook signature.');
    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw Errors.badRequest('PAYLOAD_INVALID', 'Webhook body is not JSON.');
    }
    const event = this.gateway.parseWebhook(body);

    // Record the delivery first; a unique key makes duplicates (provider retries) no-ops.
    let row = await this.prisma.paymentEvent
      .create({ data: { provider: this.gateway.name, eventKey: event.eventKey, type: event.type, reference: event.reference, payload: body as Prisma.InputJsonValue } })
      .catch(async (err) => {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return null;
        throw err;
      });
    if (!row) {
      const existing = await this.prisma.paymentEvent.findUniqueOrThrow({ where: { eventKey: event.eventKey } });
      const inFlight = !existing.processedAt && !existing.error && Date.now() - existing.createdAt.getTime() < IN_FLIGHT_MS;
      if (existing.processedAt || inFlight) return { received: true, duplicate: true };
      row = existing; // A previous delivery failed mid-way: process again.
    }

    try {
      if ((event.type === 'charge.success' || event.type === 'charge.failed') && event.reference) {
        const payment = await this.prisma.payment.findUnique({ where: { reference: event.reference } });
        // Don't trust the payload's claims: confirm with the provider's API.
        if (payment) await this.reconcile(payment);
        else this.logger.warn({ reference: event.reference }, 'Webhook for unknown payment reference');
      } else if ((event.type === 'refund.processed' || event.type === 'refund.failed') && event.reference) {
        const payment = await this.prisma.payment.findUnique({ where: { reference: event.reference } });
        if (payment) {
          await this.prisma.refund.updateMany({ where: { paymentId: payment.id, status: 'pending' }, data: { status: event.type === 'refund.processed' ? 'processed' : 'failed' } });
        }
      }
      await this.prisma.paymentEvent.update({ where: { id: row.id }, data: { processedAt: new Date(), error: null } });
    } catch (err) {
      await this.prisma.paymentEvent.update({ where: { id: row.id }, data: { error: String((err as Error).message).slice(0, 500) } });
      throw err; // 5xx makes the provider retry.
    }
    return { received: true };
  }

  // ── Applying provider results ──────────────────────────────

  private async confirm(reference: string, r: VerifyResult): Promise<void> {
    const outcome = await this.prisma.$transaction(async (tx) => {
      // Lock order before payment — the same order every other writer uses — so concurrent handlers can't deadlock.
      const pre = await tx.payment.findUniqueOrThrow({ where: { reference }, select: { orderId: true } });
      await lockOrder(tx, pre.orderId);
      await tx.$queryRaw(Prisma.sql`SELECT id FROM "Payment" WHERE reference = ${reference} FOR UPDATE`);
      const p = await tx.payment.findUniqueOrThrow({ where: { reference } });
      if (p.status === 'success' || p.status === 'refunded') return { kind: 'noop' as const, payment: p };
      if (r.amountMinor !== p.amountMinor || r.currency !== p.currency) {
        this.logger.error({ reference, expected: p.amountMinor, got: r.amountMinor, currency: r.currency }, 'Payment amount mismatch — not confirming');
        await tx.payment.update({ where: { id: p.id }, data: { status: 'failed', failureReason: 'Amount mismatch', verifiedAt: new Date() } });
        return { kind: 'mismatch' as const, payment: p };
      }
      const updated = await tx.payment.update({
        where: { id: p.id },
        data: { status: 'success', channel: r.channel, channelDetail: r.channelDetail, providerTransactionId: r.providerTransactionId, paidAt: r.paidAt ?? new Date(), verifiedAt: new Date(), failureReason: null },
      });
      return { kind: await this.lifecycle.applyPayment(tx, updated), payment: updated };
    });

    if (outcome.kind === 'noop' || outcome.kind === 'mismatch') return;
    if (outcome.kind === 'refund-required') {
      await this.lifecycle.refundPayment(outcome.payment, 'Duplicate or late payment');
      const o = await this.prisma.order.findUniqueOrThrow({ where: { id: outcome.payment.orderId } });
      await this.notifications.notify(o.buyerId, {
        type: 'payment',
        title: `Refund on order ${o.number}`,
        body: `We received an extra payment of ${formatCedis(outcome.payment.amountMinor)} and are refunding it.`,
        link: `/account/orders/${o.number}`,
      });
      return;
    }
    if (outcome.kind === 'confirmed' || outcome.kind === 'reinstated') await this.announceConfirmed(outcome.payment.orderId);
  }

  private async fail(reference: string, r: VerifyResult): Promise<void> {
    const p = await this.prisma.payment.findUnique({ where: { reference }, include: { order: true } });
    if (!p || p.status !== 'pending') return;
    const claimed = await this.prisma.payment.updateMany({
      where: { id: p.id, status: 'pending' },
      data: { status: r.status === 'abandoned' ? 'abandoned' : 'failed', failureReason: r.message?.slice(0, 200) ?? 'Payment was not completed', verifiedAt: new Date() },
    });
    if (!claimed.count) return;
    if (p.order.status === 'pending_payment') {
      await this.prisma.order.update({ where: { id: p.orderId }, data: { paymentStatus: 'failed' } });
      await this.notifications.notify(p.order.buyerId, {
        type: 'payment',
        title: `Payment for ${p.order.number} didn’t go through`,
        body: 'No money was taken. You can try again from your order page before the reservation runs out.',
        link: `/account/orders/${p.order.number}`,
      });
      this.realtime.emitToUser(p.order.buyerId, 'order:updated', { id: p.order.number });
    }
  }

  /** Tell the buyer and every seller on the order. */
  async announceConfirmed(orderId: string): Promise<void> {
    const o = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { items: true, shipments: { include: { seller: true } } } });
    const paid = o.paymentMethod !== 'cod';
    await this.notifications.notify(o.buyerId, {
      type: paid ? 'payment' : 'order',
      title: paid ? `Payment received — order ${o.number} confirmed` : `Order ${o.number} confirmed`,
      body: paid ? `We received ${formatCedis(o.totalMinor)}. Your sellers are preparing your items.` : `Pay ${formatCedis(o.totalMinor)} on delivery. Your sellers are preparing your items.`,
      link: `/account/orders/${o.number}`,
      email: {
        subject: `Your Taweh Shops order ${o.number}`,
        text: `Thanks for your order!\n\n${o.items.map((i) => `• ${i.brand} ${i.title} (${i.variantLabel}, ${i.color}) × ${i.quantity}`).join('\n')}\n\nTotal: ${formatCedis(o.totalMinor)}${paid ? ' (paid)' : ' (pay on delivery)'}`,
      },
    });
    this.realtime.emitToUser(o.buyerId, 'order:updated', { id: o.number });
    for (const s of o.shipments) {
      const count = o.items.filter((i) => i.sellerId === s.sellerId).reduce((n, i) => n + i.quantity, 0);
      await this.notifications.notify(s.seller.userId, {
        type: 'order',
        title: `New order ${o.number}`,
        body: `${count} item${count === 1 ? '' : 's'} to dispatch to ${o.shipCity}.`,
        link: '/seller-hub/orders',
        email: { subject: `New order ${o.number}`, text: `You have ${count} item${count === 1 ? '' : 's'} to dispatch to ${o.shipCity}.` },
      });
      this.realtime.emitToUser(s.seller.userId, 'order:updated', { id: o.number });
    }
  }
}
