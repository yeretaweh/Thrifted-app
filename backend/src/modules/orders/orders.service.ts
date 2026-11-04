import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma, ShipmentStatus } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { fromApi, toApi } from '../../common/enums';
import { Errors } from '../../common/errors';
import { Page, skipTake } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import { AdvanceShipmentDto } from './dto/checkout.dto';
import { lockOrder } from './inventory';
import { OrderLifecycleService } from './order-lifecycle.service';
import { orderInclude, toBuyerOrderDto, toSellerOrderDto } from './order.mapper';

/** A seller moves their shipment forward one step at a time. */
const NEXT: Partial<Record<ShipmentStatus, ShipmentStatus>> = { processing: 'shipped', shipped: 'out_for_delivery', out_for_delivery: 'delivered' };

const LABEL: Record<ShipmentStatus, string> = { processing: 'Processing', shipped: 'Shipped', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled' };

export type OrderFilter = 'all' | 'active' | 'delivered' | 'cancelled' | 'pending-payment';
export type SellerOrderFilter = 'all' | 'to-ship' | 'in-transit' | 'delivered' | 'cancelled';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly lifecycle: OrderLifecycleService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  // ── Buyer ───────────────────────────────────────────────────

  async listMine(userId: string, q: { page: number; limit: number; filter?: OrderFilter }) {
    const where: Prisma.OrderWhereInput = { buyerId: userId };
    if (q.filter === 'active') where.status = { in: ['confirmed', 'pending_payment'] };
    if (q.filter === 'delivered') where.status = 'completed';
    if (q.filter === 'cancelled') where.status = 'cancelled';
    if (q.filter === 'pending-payment') where.status = 'pending_payment';
    const [rows, total] = await Promise.all([
      this.prisma.order.findMany({ where, include: orderInclude, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.order.count({ where }),
    ]);
    return new Page(rows.map(toBuyerOrderDto), total, q.page, q.limit);
  }

  /** 404 for anyone else's order — order numbers can't be probed. */
  async getMine(userId: string, number: string) {
    const o = await this.prisma.order.findFirst({ where: { number, buyerId: userId }, include: orderInclude });
    if (!o) throw Errors.notFound('Order');
    return toBuyerOrderDto(o);
  }

  async cancelMine(userId: string, number: string, reason: string) {
    const o = await this.prisma.order.findFirst({ where: { number, buyerId: userId }, select: { id: true } });
    if (!o) throw Errors.notFound('Order');
    return toBuyerOrderDto(await this.lifecycle.cancel(o.id, { kind: 'buyer', id: userId }, reason));
  }

  /** Did this buyer receive (or at least pay for) this product? Used for verified reviews. */
  async purchasedItem(userId: string, productId: string) {
    return this.prisma.orderItem.findFirst({
      where: { productId, order: { buyerId: userId, OR: [{ status: 'completed' }, { status: 'confirmed', paymentStatus: 'paid' }, { status: 'confirmed', paymentMethod: 'cod' }] } },
      orderBy: { order: { createdAt: 'desc' } },
    });
  }

  // ── Seller ──────────────────────────────────────────────────

  /** Orders containing this shop's items, once confirmed (unpaid online orders stay hidden). */
  async listForSeller(sellerId: string, q: { page: number; limit: number; filter?: SellerOrderFilter }) {
    const shipment: Prisma.ShipmentWhereInput = { sellerId };
    if (q.filter === 'to-ship') shipment.status = 'processing';
    if (q.filter === 'in-transit') shipment.status = { in: ['shipped', 'out_for_delivery'] };
    if (q.filter === 'delivered') shipment.status = 'delivered';
    if (q.filter === 'cancelled') shipment.status = 'cancelled';
    const where: Prisma.OrderWhereInput = { confirmedAt: { not: null }, shipments: { some: shipment } };
    const [rows, total, counts] = await Promise.all([
      this.prisma.order.findMany({ where, include: { ...orderInclude, buyer: { select: { name: true } } }, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.order.count({ where }),
      this.prisma.shipment.groupBy({ by: ['status'], where: { sellerId, order: { confirmedAt: { not: null } } }, _count: true }),
    ]);
    const byStatus = Object.fromEntries(counts.map((c) => [toApi(c.status), c._count]));
    return new Page(rows.map((o) => toSellerOrderDto(o, sellerId)), total, q.page, q.limit, { counts: byStatus });
  }

  async getForSeller(sellerId: string, number: string) {
    const o = await this.prisma.order.findFirst({ where: { number, confirmedAt: { not: null }, shipments: { some: { sellerId } } }, include: { ...orderInclude, buyer: { select: { name: true } } } });
    if (!o) throw Errors.notFound('Order');
    return toSellerOrderDto(o, sellerId);
  }

  /**
   * processing → shipped → out-for-delivery → delivered, one step at a time,
   * only on the caller's own shipment. When every shipment is delivered the
   * order completes and cash on delivery is marked collected.
   */
  async advanceShipment(user: AuthUser, number: string, dto: AdvanceShipmentDto) {
    const sellerId = user.sellerId!;
    const found = await this.prisma.order.findFirst({ where: { number, shipments: { some: { sellerId } } }, select: { id: true } });
    if (!found) throw Errors.notFound('Order');

    const { order, next, shop } = await this.prisma.$transaction(async (tx) => {
      await lockOrder(tx, found.id);
      const o = await tx.order.findUniqueOrThrow({ where: { id: found.id }, include: { shipments: true } });
      const s = o.shipments.find((x) => x.sellerId === sellerId)!;
      if (o.status !== 'confirmed') throw Errors.conflict('SHIPMENT_LOCKED', o.status === 'pending_payment' ? 'This order hasn’t been paid yet.' : 'This shipment can no longer be updated.');
      const next = NEXT[s.status];
      if (!next) throw Errors.conflict('SHIPMENT_FINAL', 'This shipment cannot be updated.');
      if (dto.status && fromApi<ShipmentStatus>(dto.status) !== next) {
        throw Errors.conflict('TRANSITION_INVALID', `A ${LABEL[s.status].toLowerCase()} shipment can only move to “${LABEL[next]}”.`);
      }
      const shop = await tx.sellerProfile.findUniqueOrThrow({ where: { id: sellerId }, select: { name: true } });
      const tracking = dto.trackingNumber?.trim() || s.trackingNumber;
      const notes: Record<string, string> = {
        shipped: `${shop.name} handed your parcel to the courier${tracking ? ` (tracking ${tracking})` : ''}.`,
        out_for_delivery: 'Your parcel is with a rider and will arrive today.',
        delivered: o.shippingMethodCode === 'pickup' ? 'Collected from the seller hub.' : 'Delivered. Enjoy your new piece!',
      };
      const now = new Date();
      await tx.shipment.update({
        where: { id: s.id },
        data: { status: next, trackingNumber: tracking, ...(next === 'shipped' ? { shippedAt: now } : {}), ...(next === 'delivered' ? { deliveredAt: now } : {}) },
      });
      await tx.shipmentEvent.create({ data: { shipmentId: s.id, status: next, note: notes[next], actorId: user.id } });

      const all = await tx.shipment.findMany({ where: { orderId: o.id } });
      if (all.every((x) => x.status === 'delivered' || x.status === 'cancelled') && all.some((x) => x.status === 'delivered')) {
        const cod = o.paymentMethod === 'cod' && o.paymentStatus === 'pending';
        await tx.order.update({ where: { id: o.id }, data: { status: 'completed' as OrderStatus, completedAt: now, ...(cod ? { paymentStatus: 'paid', paidAt: now } : {}) } });
        if (cod) await tx.payment.updateMany({ where: { orderId: o.id, provider: 'cod', status: 'pending' }, data: { status: 'success', paidAt: now, verifiedAt: now } });
      }
      return { order: o, next, shop };
    });

    const note = { shipped: 'shipped', out_for_delivery: 'out for delivery', delivered: 'delivered' }[next as 'shipped'];
    await this.notifications.notify(order.buyerId, {
      type: 'shipping',
      title: `${LABEL[next]}: order ${order.number}`,
      body: `Your items from ${shop.name} are ${note}.`,
      link: `/account/orders/${order.number}`,
      email: next === 'out_for_delivery' ? undefined : { subject: `Order ${order.number}: ${LABEL[next].toLowerCase()}`, text: `Your items from ${shop.name} are ${note}.` },
    });
    this.realtime.emitToUser(order.buyerId, 'order:updated', { id: order.number });
    return this.getForSeller(sellerId, number);
  }
}
