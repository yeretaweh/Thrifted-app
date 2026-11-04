import { Order, OrderItem, Payment, Shipment, ShipmentEvent } from '@prisma/client';
import { toApi } from '../../common/enums';
import { fromMinor } from '../../common/money';

export const orderInclude = {
  items: { orderBy: { id: 'asc' as const } },
  shipments: { include: { events: { orderBy: { createdAt: 'asc' as const } } }, orderBy: { createdAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'desc' as const } },
};

export type FullOrder = Order & { items: OrderItem[]; shipments: (Shipment & { events: ShipmentEvent[] })[]; payments: Payment[] };

const METHOD_LABEL = { momo: 'Mobile Money', card: 'Card', cod: 'Cash on delivery' } as const;

const line = (i: OrderItem) => ({
  id: i.id,
  productId: i.productId,
  title: i.title,
  brand: i.brand,
  image: i.imageUrl,
  size: i.variantLabel,
  optionLabel: i.optionLabel,
  color: i.color,
  qty: i.quantity,
  price: fromMinor(i.unitPriceMinor),
  lineTotal: fromMinor(i.lineTotalMinor),
  sellerId: i.sellerId,
});

const shipment = (s: Shipment & { events: ShipmentEvent[] }) => ({
  sellerId: s.sellerId,
  status: toApi(s.status),
  trackingNumber: s.trackingNumber ?? undefined,
  events: s.events.map((e) => ({ status: toApi(e.status), at: e.createdAt.toISOString(), note: e.note })),
});

const address = (o: Order) => ({ fullName: o.shipFullName, phone: o.shipPhone, region: o.shipRegion, city: o.shipCity, street: o.shipStreet, gps: o.shipGps ?? undefined });

const delivery = (o: Order) => ({ id: o.shippingMethodCode, label: o.shippingLabel, price: fromMinor(o.shippingMinor), etaFrom: o.etaFrom.toISOString(), etaTo: o.etaTo.toISOString() });

/** The buyer's view of their own order. `id` is the public order number (TW-…). */
export function toBuyerOrderDto(o: FullOrder) {
  const paid = o.payments.find((p) => p.status === 'success');
  const pendingWindow = o.status === 'pending_payment' && !!o.reservationExpiresAt && o.reservationExpiresAt > new Date();
  return {
    id: o.number,
    uuid: o.id,
    status: toApi(o.status),
    createdAt: o.createdAt.toISOString(),
    email: o.contactEmail,
    address: address(o),
    delivery: delivery(o),
    payment: {
      method: o.paymentMethod,
      summary: paid?.channelDetail ?? METHOD_LABEL[o.paymentMethod],
      status: o.paymentStatus,
      reference: o.payments[0]?.reference,
    },
    lines: o.items.map(line),
    shipments: o.shipments.map(shipment),
    subtotal: fromMinor(o.subtotalMinor),
    discount: fromMinor(o.discountMinor),
    promo: o.promoCode ?? undefined,
    shipping: fromMinor(o.shippingMinor),
    total: fromMinor(o.totalMinor),
    currency: o.currency,
    reservationExpiresAt: o.reservationExpiresAt?.toISOString(),
    canPay: pendingWindow,
    canCancel: canCancel(o),
    paidAt: o.paidAt?.toISOString(),
    cancelledAt: o.cancelledAt?.toISOString(),
    cancelReason: o.cancelReason ?? undefined,
  };
}

/**
 * A seller's view: only their own shipment and lines, the delivery address
 * they need to ship, and their share of the money — never other sellers'
 * items, the buyer's email, or order-wide totals.
 */
export function toSellerOrderDto(o: FullOrder & { buyer: { name: string } }, sellerId: string) {
  const s = o.shipments.find((x) => x.sellerId === sellerId)!;
  const items = o.items.filter((i) => i.sellerId === sellerId);
  return {
    id: o.number,
    status: toApi(o.status),
    createdAt: o.createdAt.toISOString(),
    buyerName: o.shipFullName || o.buyer.name,
    address: address(o),
    delivery: { id: o.shippingMethodCode, label: o.shippingLabel, etaFrom: o.etaFrom.toISOString(), etaTo: o.etaTo.toISOString() },
    payment: { method: o.paymentMethod, status: o.paymentStatus },
    lines: items.map(line),
    shipment: { ...shipment(s), shippedAt: s.shippedAt?.toISOString(), deliveredAt: s.deliveredAt?.toISOString() },
    subtotal: fromMinor(items.reduce((sum, i) => sum + i.lineTotalMinor, 0)),
    units: items.reduce((sum, i) => sum + i.quantity, 0),
    cancelledAt: o.cancelledAt?.toISOString(),
  };
}

/** Buyers can cancel until any seller has shipped. */
export function canCancel(o: Pick<Order, 'status'> & { shipments: Pick<Shipment, 'status'>[] }): boolean {
  return (o.status === 'pending_payment' || o.status === 'confirmed') && o.shipments.every((s) => s.status === 'processing');
}
