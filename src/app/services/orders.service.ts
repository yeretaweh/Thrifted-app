import { computed, inject, Injectable } from '@angular/core';
import { AuthService, Result } from './auth.service';
import { CartService, DeliveryOption, DELIVERY_OPTIONS, FREE_DELIVERY_THRESHOLD } from './cart.service';
import { InventoryService } from './inventory.service';
import { NotificationsService } from './notifications.service';
import { SellersService } from './sellers.service';
import { persistedSignal, readStore, writeStore } from './storage';

export interface OrderLine {
  productId: string;
  title: string;
  brand: string;
  image: string;
  size: string;
  /** "Size", "Storage", "Capacity"… */
  optionLabel: string;
  color: string;
  qty: number;
  price: number;
  sellerId: string;
}

export interface ShippingAddress {
  fullName: string;
  phone: string;
  region: string;
  city: string;
  street: string;
  gps?: string;
}

export type PaymentMethod = 'momo' | 'card' | 'cod';
export type PaymentStatus = 'paid' | 'pending' | 'refunded' | 'voided';
export type ShipmentStatus = 'processing' | 'shipped' | 'out-for-delivery' | 'delivered' | 'cancelled';

export interface ShipmentEvent {
  status: ShipmentStatus;
  at: string;
  note: string;
}

/** Items in an order are shipped separately by each seller. */
export interface Shipment {
  sellerId: string;
  status: ShipmentStatus;
  trackingNumber?: string;
  events: ShipmentEvent[];
}

export interface Order {
  id: string;
  createdAt: string;
  email: string;
  address: ShippingAddress;
  delivery: { id: DeliveryOption['id']; label: string; price: number; etaFrom: string; etaTo: string };
  payment: { method: PaymentMethod; summary: string; status: PaymentStatus };
  lines: OrderLine[];
  shipments: Shipment[];
  subtotal: number;
  discount: number;
  promo?: string;
  total: number;
  cancelledAt?: string;
}

export type PlaceOrderResult = { ok: true; order: Order } | { ok: false; error: string };

export const SHIPMENT_STEPS: ShipmentStatus[] = ['processing', 'shipped', 'out-for-delivery', 'delivered'];

export const SHIPMENT_LABELS: Record<ShipmentStatus, string> = {
  processing: 'Processing',
  shipped: 'Shipped',
  'out-for-delivery': 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  paid: 'Paid',
  pending: 'Pay on delivery',
  refunded: 'Refunded',
  voided: 'Cancelled — not charged',
};

/** Adds business days (Mon–Sat; we don't deliver on Sundays). */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) added++;
  }
  return d;
}

export function deliveryPrice(option: DeliveryOption, subtotalAfterDiscount: number): number {
  return option.id === 'standard' && subtotalAfterDiscount >= FREE_DELIVERY_THRESHOLD ? 0 : option.price;
}

/** The order's overall delivery status is that of its least-advanced shipment. */
export function orderStatus(o: Order): ShipmentStatus {
  if (o.cancelledAt) return 'cancelled';
  return o.shipments.reduce<ShipmentStatus>(
    (min, s) => (SHIPMENT_STEPS.indexOf(s.status) < SHIPMENT_STEPS.indexOf(min) ? s.status : min),
    'delivered',
  );
}

export function canCancel(o: Order): boolean {
  return !o.cancelledAt && o.shipments.every((s) => s.status === 'processing');
}

const GUEST_ORDERS = 'guest_orders';

@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly cart = inject(CartService);
  private readonly inventory = inject(InventoryService);
  private readonly auth = inject(AuthService);
  private readonly sellers = inject(SellersService);
  private readonly notifications = inject(NotificationsService);
  private readonly orders = persistedSignal<Order[]>('orders', []);

  constructor() {
    // Orders placed before shipment tracking existed.
    if (this.orders().some((o) => !o.shipments)) {
      this.orders.update((list) => list.map((o) => (o.shipments ? o : this.migrate(o))));
    }
  }

  /** Orders for the signed-in buyer, newest first. */
  readonly mine = computed(() => {
    const u = this.auth.user();
    return u && u.role === 'buyer' ? this.orders().filter((o) => o.email === u.email) : [];
  });

  /** Orders containing the signed-in seller's items. */
  readonly forMyShop = computed(() => {
    const sellerId = this.auth.role() === 'seller' ? this.auth.user()?.sellerId : undefined;
    return sellerId ? this.orders().filter((o) => o.shipments.some((s) => s.sellerId === sellerId)) : [];
  });

  /**
   * An order the current visitor may see: their own as a buyer, one containing
   * their shop's items as a seller, or a guest order placed in this browser session.
   */
  byId(id: string): Order | undefined {
    const o = this.orders().find((x) => x.id === id);
    if (!o) return undefined;
    const u = this.auth.user();
    if (u?.role === 'buyer' && o.email === u.email) return o;
    if (u?.role === 'seller' && o.shipments.some((s) => s.sellerId === u.sellerId)) return o;
    if (!u && readStore<string[]>(GUEST_ORDERS, [], sessionStorage).includes(id)) return o;
    return undefined;
  }

  hasPurchased(productId: string, email?: string): boolean {
    return !!email && this.orders().some((o) => o.email === email && !o.cancelledAt && o.lines.some((l) => l.productId === productId));
  }

  place(input: { email: string; address: ShippingAddress; deliveryId: DeliveryOption['id']; payment: { method: PaymentMethod; summary: string } }): PlaceOrderResult {
    if (this.auth.role() === 'seller') return { ok: false, error: 'Seller accounts can’t place orders. Sign in with a buyer account.' };
    const lines = this.cart.lines();
    if (!lines.length) return { ok: false, error: 'Your bag is empty.' };
    if (this.cart.problems().length) {
      return { ok: false, error: 'Some items in your bag are no longer available in the quantity you selected. Please review your bag.' };
    }
    const option = DELIVERY_OPTIONS.find((d) => d.id === input.deliveryId) ?? DELIVERY_OPTIONS[0];
    const subtotal = this.cart.subtotal();
    const discount = this.cart.discount();
    const shipping = deliveryPrice(option, subtotal - discount);
    const now = new Date();
    const at = now.toISOString();
    const sellerIds = [...new Set(lines.map((l) => l.product.sellerId))];

    const order: Order = {
      id: `TW-${now.getFullYear().toString().slice(2)}${crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase()}`,
      createdAt: at,
      // Signed-in buyers always order under their own account email.
      email: (this.auth.user()?.email ?? input.email).trim().toLowerCase(),
      address: input.address,
      delivery: {
        id: option.id,
        label: option.label,
        price: shipping,
        etaFrom: addBusinessDays(now, option.days[0]).toISOString(),
        etaTo: addBusinessDays(now, option.days[1]).toISOString(),
      },
      payment: { ...input.payment, status: input.payment.method === 'cod' ? 'pending' : 'paid' },
      lines: lines.map((l) => ({
        productId: l.productId,
        title: l.product.title,
        brand: l.product.brand,
        image: l.product.images[0].thumb,
        size: l.size,
        optionLabel: l.product.optionLabel,
        color: l.color,
        qty: l.qty,
        price: l.product.price,
        sellerId: l.product.sellerId,
      })),
      shipments: sellerIds.map((sellerId) => ({ sellerId, status: 'processing', events: [{ status: 'processing', at, note: 'Order received — the seller is preparing your items.' }] })),
      subtotal,
      discount,
      promo: discount ? this.cart.promoCode()?.code : undefined,
      total: Math.round((subtotal - discount + shipping) * 100) / 100,
    };

    this.inventory.recordSale(lines.map((l) => ({ productId: l.productId, size: l.size, qty: l.qty })));
    this.orders.update((list) => [order, ...list]);
    this.cart.clear();
    if (!this.auth.user()) writeStore(GUEST_ORDERS, [...readStore<string[]>(GUEST_ORDERS, [], sessionStorage), order.id], sessionStorage);
    for (const sellerId of sellerIds) {
      const count = order.lines.filter((l) => l.sellerId === sellerId).reduce((s, l) => s + l.qty, 0);
      for (const email of this.auth.sellerEmails(sellerId)) {
        this.notifications.notify(email, { type: 'order', title: `New order ${order.id}`, body: `${count} item${count === 1 ? '' : 's'} to dispatch to ${order.address.city}.`, link: '/seller-hub/orders' });
      }
    }
    return { ok: true, order };
  }

  /** Buyers can cancel until any seller has shipped. Stock is returned and payment refunded. */
  cancel(id: string, reason: string): Result {
    const u = this.auth.user();
    const o = this.orders().find((x) => x.id === id);
    if (!u || !o || o.email !== u.email) return { ok: false, error: 'Order not found.' };
    if (!canCancel(o)) return { ok: false, error: 'This order has already shipped and can no longer be cancelled.' };
    const at = new Date().toISOString();
    this.update(id, (x) => ({
      ...x,
      cancelledAt: at,
      payment: { ...x.payment, status: x.payment.status === 'paid' ? 'refunded' : 'voided' },
      shipments: x.shipments.map((s) => ({ ...s, status: 'cancelled', events: [...s.events, { status: 'cancelled', at, note: `Cancelled by buyer${reason ? ': ' + reason : ''}.` }] })),
    }));
    this.inventory.recordSale(o.lines.map((l) => ({ productId: l.productId, size: l.size, qty: -l.qty })));
    for (const s of o.shipments) {
      for (const email of this.auth.sellerEmails(s.sellerId)) {
        this.notifications.notify(email, { type: 'order', title: `Order ${o.id} was cancelled`, body: 'The buyer cancelled before dispatch. Stock has been returned to your listings.', link: '/seller-hub/orders' });
      }
    }
    return { ok: true };
  }

  /** Sellers move their own shipment forward one step at a time. */
  advanceShipment(orderId: string, trackingNumber?: string): Result {
    const u = this.auth.user();
    const o = this.orders().find((x) => x.id === orderId);
    const shipment = o?.shipments.find((s) => s.sellerId === u?.sellerId);
    if (!u || u.role !== 'seller' || !o || !shipment) return { ok: false, error: 'You can only update your own shipments.' };
    const next = SHIPMENT_STEPS[SHIPMENT_STEPS.indexOf(shipment.status) + 1];
    if (!next || o.cancelledAt) return { ok: false, error: 'This shipment cannot be updated.' };
    const shop = this.sellers.byId(shipment.sellerId)?.name ?? 'The seller';
    const notes: Record<ShipmentStatus, string> = {
      processing: '',
      shipped: `${shop} handed your parcel to the courier${trackingNumber ? ` (tracking ${trackingNumber})` : ''}.`,
      'out-for-delivery': 'Your parcel is with a rider and will arrive today.',
      delivered: o.delivery.id === 'pickup' ? 'Collected from the seller hub.' : 'Delivered. Enjoy your new piece!',
      cancelled: '',
    };
    const at = new Date().toISOString();
    this.update(orderId, (x) => {
      const shipments = x.shipments.map((s) =>
        s.sellerId === shipment.sellerId ? { ...s, status: next, trackingNumber: trackingNumber || s.trackingNumber, events: [...s.events, { status: next, at, note: notes[next] }] } : s,
      );
      // Cash on delivery is collected once everything has arrived.
      const allDelivered = shipments.every((s) => s.status === 'delivered');
      return { ...x, shipments, payment: allDelivered && x.payment.status === 'pending' ? { ...x.payment, status: 'paid' } : x.payment };
    });
    this.notifications.notify(o.email, { type: 'order', title: `${SHIPMENT_LABELS[next]}: order ${o.id}`, body: notes[next], link: `/account/orders/${o.id}` });
    return { ok: true };
  }

  private update(id: string, fn: (o: Order) => Order): void {
    this.orders.update((list) => list.map((o) => (o.id === id ? fn(o) : o)));
  }

  private migrate(o: Order): Order {
    const legacy = o as Order & { payment: Order['payment'] };
    return {
      ...legacy,
      payment: { ...legacy.payment, status: legacy.payment.status ?? (legacy.payment.method === 'cod' ? 'pending' : 'paid') },
      lines: legacy.lines.map((l) => ({ ...l, optionLabel: l.optionLabel ?? 'Size' })),
      shipments: [...new Set(legacy.lines.map((l) => l.sellerId))].map((sellerId) => ({
        sellerId,
        status: 'processing' as const,
        events: [{ status: 'processing' as const, at: legacy.createdAt, note: 'Order received — the seller is preparing your items.' }],
      })),
    };
  }
}
