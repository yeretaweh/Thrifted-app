import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Realtime } from '../core/realtime';
import { AuthService, Result } from './auth.service';

export interface OrderLine {
  id?: string;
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
export type PaymentStatus = 'paid' | 'pending' | 'failed' | 'refunded' | 'voided';
export type ShipmentStatus = 'processing' | 'shipped' | 'out-for-delivery' | 'delivered' | 'cancelled';
export type OrderState = 'pending-payment' | 'confirmed' | 'completed' | 'cancelled';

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

/** A buyer's order. `id` is the public order number (TW-…). */
export interface Order {
  id: string;
  status: OrderState;
  createdAt: string;
  email: string;
  address: ShippingAddress;
  delivery: { id: string; label: string; price: number; etaFrom: string; etaTo: string };
  payment: { method: PaymentMethod; summary: string; status: PaymentStatus; reference?: string };
  lines: OrderLine[];
  shipments: Shipment[];
  subtotal: number;
  discount: number;
  promo?: string;
  shipping: number;
  total: number;
  reservationExpiresAt?: string;
  /** Unpaid online order still inside its payment window. */
  canPay: boolean;
  canCancel: boolean;
  cancelledAt?: string;
}

/** A seller's view of an order: only their shipment and lines. */
export interface SellerOrder {
  id: string;
  status: OrderState;
  createdAt: string;
  buyerName: string;
  address: ShippingAddress;
  delivery: { id: string; label: string; etaFrom: string; etaTo: string };
  payment: { method: PaymentMethod; status: PaymentStatus };
  lines: OrderLine[];
  shipment: Shipment & { shippedAt?: string; deliveredAt?: string };
  subtotal: number;
  units: number;
  cancelledAt?: string;
}

export type PlaceOrderResult =
  | { ok: true; order: Order; payment?: { reference: string; authorizationUrl: string }; paymentError?: string }
  | { ok: false; error: string; code?: string };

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
  pending: 'Awaiting payment',
  failed: 'Payment failed',
  refunded: 'Refunded',
  voided: 'Cancelled — not charged',
};

/** Payment label in context: unpaid cash-on-delivery orders are "Pay on delivery". */
export function paymentLabel(p: { method: PaymentMethod; status: PaymentStatus }): string {
  return p.method === 'cod' && p.status === 'pending' ? 'Pay on delivery' : PAYMENT_LABELS[p.status];
}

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

/** The order's overall delivery status is that of its least-advanced shipment. */
export function orderStatus(o: Pick<Order, 'status' | 'shipments'>): ShipmentStatus {
  if (o.status === 'cancelled') return 'cancelled';
  return o.shipments.reduce<ShipmentStatus>((min, s) => (SHIPMENT_STEPS.indexOf(s.status) < SHIPMENT_STEPS.indexOf(min) ? s.status : min), 'delivered');
}

export function canCancel(o: Order): boolean {
  return o.canCancel;
}

const fail = (err: unknown) => {
  const e = ApiError.from(err);
  return { ok: false as const, error: e.message, code: e.code };
};

/**
 * Orders from the API: the signed-in buyer's purchases, or the orders a
 * seller has to fulfil. Lists refresh live when the server pushes
 * `order:updated` (payment confirmed, shipment moved, cancellation).
 */
@Injectable({ providedIn: 'root' })
export class OrdersService {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly buyerOrders = signal<Order[]>([]);
  private readonly shopOrders = signal<SellerOrder[]>([]);
  readonly loaded = signal(false);

  /** Orders for the signed-in buyer, newest first. */
  readonly mine = computed(() => (this.auth.role() === 'buyer' ? this.buyerOrders() : []));
  /** Orders containing the signed-in seller's items. */
  readonly forMyShop = computed(() => (this.auth.role() === 'seller' ? this.shopOrders() : []));

  constructor() {
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        this.buyerOrders.set([]);
        this.shopOrders.set([]);
        this.loaded.set(false);
        if (user) void this.reload();
      });
    });
    inject(Realtime).on<{ id: string }>('order:updated', () => void this.reload());
  }

  async reload(): Promise<void> {
    const role = this.auth.role();
    try {
      if (role === 'buyer') this.buyerOrders.set((await this.api.page<Order>('/orders', { limit: 100 })).data);
      if (role === 'seller') this.shopOrders.set((await this.api.page<SellerOrder>('/sellers/me/orders', { limit: 100 })).data);
    } finally {
      this.loaded.set(true);
    }
  }

  /** An order the buyer has in memory (call `load` to fetch it). */
  byId(id: string): Order | undefined {
    return this.buyerOrders().find((o) => o.id === id);
  }

  async load(id: string): Promise<Order | undefined> {
    try {
      const o = await this.api.get<Order>(`/orders/${encodeURIComponent(id)}`);
      this.buyerOrders.update((l) => (l.some((x) => x.id === o.id) ? l.map((x) => (x.id === o.id ? o : x)) : [o, ...l]));
      return o;
    } catch {
      return undefined;
    }
  }

  async place(input: {
    address?: ShippingAddress & { label?: string };
    addressId?: string;
    saveAddress?: boolean;
    deliveryId: string;
    paymentMethod: PaymentMethod;
    idempotencyKey: string;
    expectedTotal: number;
  }): Promise<PlaceOrderResult> {
    try {
      const r = await this.api.post<{ order: Order; payment?: { reference: string; authorizationUrl: string }; paymentError?: string }>('/orders', {
        address: input.addressId ? undefined : { label: input.address?.label ?? 'Home', ...input.address },
        addressId: input.addressId,
        saveAddress: input.saveAddress,
        shippingMethod: input.deliveryId,
        paymentMethod: input.paymentMethod,
        idempotencyKey: input.idempotencyKey,
        expectedTotal: input.expectedTotal,
      });
      this.buyerOrders.update((l) => [r.order, ...l.filter((o) => o.id !== r.order.id)]);
      return { ok: true, ...r };
    } catch (err) {
      return fail(err);
    }
  }

  /** Start (or retry) payment for an unpaid order. */
  async pay(id: string): Promise<{ ok: true; authorizationUrl: string } | { ok: false; error: string }> {
    try {
      const r = await this.api.post<{ authorizationUrl: string }>(`/payments/orders/${encodeURIComponent(id)}/initialize`);
      return { ok: true, authorizationUrl: r.authorizationUrl };
    } catch (err) {
      return fail(err);
    }
  }

  /** After returning from the hosted payment page: the API re-checks with the provider. */
  async verifyPayment(reference: string): Promise<{ ok: true; status: string; message?: string; order: Order } | { ok: false; error: string }> {
    try {
      const r = await this.api.get<{ status: string; message?: string; order: Order }>(`/payments/verify/${encodeURIComponent(reference)}`);
      this.buyerOrders.update((l) => (l.some((x) => x.id === r.order.id) ? l.map((x) => (x.id === r.order.id ? r.order : x)) : [r.order, ...l]));
      return { ok: true, ...r };
    } catch (err) {
      return fail(err);
    }
  }

  /** Buyers can cancel until any seller has shipped. Stock is returned and payment refunded. */
  async cancel(id: string, reason: string): Promise<Result> {
    try {
      const o = await this.api.post<Order>(`/orders/${encodeURIComponent(id)}/cancel`, { reason });
      this.buyerOrders.update((l) => l.map((x) => (x.id === o.id ? o : x)));
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  /** Sellers move their own shipment forward one step at a time. */
  async advanceShipment(orderId: string, trackingNumber?: string): Promise<Result & { order?: SellerOrder }> {
    try {
      const o = await this.api.post<SellerOrder>(`/sellers/me/orders/${encodeURIComponent(orderId)}/advance`, { trackingNumber });
      this.shopOrders.update((l) => l.map((x) => (x.id === o.id ? o : x)));
      return { ok: true, order: o };
    } catch (err) {
      return fail(err);
    }
  }

  /** Can the signed-in buyer review this product (bought it, not yet reviewed)? */
  async reviewEligibility(productId: string): Promise<{ canReview: boolean; reason?: string; size?: string }> {
    if (this.auth.role() !== 'buyer') return { canReview: false, reason: 'Sign in with the buyer account you ordered with to review this item.' };
    try {
      return await this.api.get(`/products/${encodeURIComponent(productId)}/reviews/eligibility`);
    } catch {
      return { canReview: false };
    }
  }
}
