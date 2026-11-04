import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Product } from '../models/product';
import { AuthService } from './auth.service';
import { ProductDto, ProductService, toProduct } from './product.service';
import { persistedSignal } from './storage';

interface StoredLine {
  productId: string;
  size: string;
  color: string;
  qty: number;
}

export interface CartLine extends StoredLine {
  /** Bag line id (server) or `product|size|colour` (guest bag). */
  key: string;
  product: Product;
  /** Units currently available in this size (may have changed since it was added). */
  available: number;
  lineTotal: number;
  problem?: 'unavailable' | 'sold-out' | 'insufficient-stock';
}

export interface AppliedPromo {
  code: string;
  description: string;
  /** False when the code is saved on the bag but doesn't qualify right now (e.g. subtotal too low). */
  active: boolean;
}

export interface DeliveryOption {
  id: 'standard' | 'express' | 'pickup' | string;
  label: string;
  detail: string;
  price: number;
  /** Business days, inclusive range. */
  days: [number, number];
  /** Free when the discounted subtotal reaches this. */
  freeOver?: number;
  /** Regions it's offered in; empty means nationwide. */
  regions: string[];
}

interface ServerCart {
  items: { id: string; productId: string; size: string; color: string; qty: number; available: number; unitPrice: number; lineTotal: number; problem?: CartLine['problem']; product: ProductDto }[];
  count: number;
  promo: AppliedPromo | null;
  subtotal: number;
  discount: number;
  savings: number;
  problems: number;
}

export type AddResult = { ok: true } | { ok: false; reason: string };

const lineKey = (productId: string, size: string, color: string) => `${productId}|${size}|${color}`;
const failed = (err: unknown): AddResult => ({ ok: false, reason: ApiError.from(err).message });

/**
 * The shopping bag. Guests keep a bag on this device; buyers' bags live on the
 * server, so they follow the account across devices and prices/stock are
 * always the server's. A guest bag is merged in when a buyer signs in.
 * Totals shown here are for display — checkout recomputes everything server-side.
 */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly api = inject(Api);
  private readonly productsSvc = inject(ProductService);
  private readonly auth = inject(AuthService);
  private readonly guest = persistedSignal<StoredLine[]>('cart', []);
  private readonly server = signal<ServerCart | null>(null);
  readonly busy = signal(false);
  readonly deliveryOptions = signal<DeliveryOption[]>([]);

  private readonly isBuyer = computed(() => this.auth.role() === 'buyer');

  constructor() {
    void this.loadDelivery();
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (user?.role === 'buyer') void this.syncAfterSignIn();
        else this.server.set(null);
      });
    });
  }

  readonly lines = computed<CartLine[]>(() => {
    if (this.isBuyer()) {
      return (this.server()?.items ?? []).map((i) => ({ key: i.id, productId: i.productId, size: i.size, color: i.color, qty: i.qty, available: i.available, lineTotal: i.lineTotal, problem: i.problem, product: toProduct(i.product) }));
    }
    if (this.auth.isLoggedIn()) return []; // sellers and admins don't have a bag
    return this.guest().flatMap((l) => {
      const product = this.productsSvc.findById(l.productId);
      if (!product) return [];
      const available = this.productsSvc.stockFor(product, l.size);
      return [{ ...l, key: lineKey(l.productId, l.size, l.color), product, available, lineTotal: product.price * l.qty, problem: l.qty > available ? (available ? 'insufficient-stock' : 'sold-out') : undefined }];
    });
  });

  readonly count = computed(() => this.lines().reduce((s, l) => s + l.qty, 0));
  readonly subtotal = computed(() => (this.isBuyer() ? (this.server()?.subtotal ?? 0) : this.lines().reduce((s, l) => s + l.lineTotal, 0)));
  /** Lines that can't be bought as-is because stock dropped. */
  readonly problems = computed(() => this.lines().filter((l) => l.problem));
  /** Savings against original prices — shown to reinforce the value of buying pre-loved. */
  readonly savings = computed(() => this.lines().reduce((s, l) => s + ((l.product.originalPrice ?? l.product.price) - l.product.price) * l.qty, 0));
  readonly promoCode = computed<AppliedPromo | null>(() => this.server()?.promo ?? null);
  readonly promo = computed(() => this.promoCode()?.code ?? null);
  readonly discount = computed(() => this.server()?.discount ?? 0);

  readonly standardDelivery = computed(() => this.deliveryOptions().find((d) => d.id === 'standard'));
  readonly freeDeliveryThreshold = computed(() => this.standardDelivery()?.freeOver ?? 500);

  has(productId: string): boolean {
    return this.lines().some((l) => l.productId === productId);
  }

  qtyInCart(productId: string, size: string): number {
    return this.lines()
      .filter((l) => l.productId === productId && l.size === size)
      .reduce((s, l) => s + l.qty, 0);
  }

  async add(product: Product, size: string, color: string, qty = 1): Promise<AddResult> {
    const role = this.auth.role();
    if (role === 'seller' || role === 'admin') return { ok: false, reason: 'Only buyer accounts can make purchases. Sign in with a buyer account to shop.' };
    if (role === 'buyer') return this.call(() => this.api.post<ServerCart>('/cart/items', { productId: product.id, size, color, qty }));

    const available = this.productsSvc.stockFor(product, size);
    if (available === 0) return { ok: false, reason: `Size ${size} is sold out.` };
    const already = this.qtyInCart(product.id, size);
    if (already + qty > available) {
      return {
        ok: false,
        reason: available === 1 ? 'This is a one-of-a-kind item and it is already in your bag.' : `Only ${available} available in ${size} — you already have ${already} in your bag.`,
      };
    }
    const key = lineKey(product.id, size, color);
    this.guest.update((lines) => {
      const existing = lines.find((l) => lineKey(l.productId, l.size, l.color) === key);
      return existing ? lines.map((l) => (l === existing ? { ...l, qty: l.qty + qty } : l)) : [...lines, { productId: product.id, size, color, qty }];
    });
    return { ok: true };
  }

  async setQty(key: string, qty: number): Promise<void> {
    if (this.isBuyer()) {
      await this.call(() => this.api.patch<ServerCart>(`/cart/items/${key}`, { qty: Math.max(1, qty) }));
      return;
    }
    const line = this.lines().find((l) => l.key === key);
    if (!line) return;
    const otherSameSize = this.qtyInCart(line.productId, line.size) - line.qty;
    const clamped = Math.max(1, Math.min(qty, line.available - otherSameSize));
    this.guest.update((lines) => lines.map((l) => (lineKey(l.productId, l.size, l.color) === key ? { ...l, qty: clamped } : l)));
  }

  async remove(key: string): Promise<void> {
    if (this.isBuyer()) {
      await this.call(() => this.api.delete<ServerCart>(`/cart/items/${key}`));
      return;
    }
    this.guest.update((lines) => lines.filter((l) => lineKey(l.productId, l.size, l.color) !== key));
  }

  /** Trim quantities to what's available and drop sold-out lines. */
  async fixProblems(): Promise<void> {
    if (this.isBuyer()) {
      await this.call(() => this.api.post<ServerCart>('/cart/fix'));
      return;
    }
    const byKey = new Map(this.lines().map((l) => [l.key, l.available]));
    this.guest.update((lines) => lines.map((l) => ({ ...l, qty: Math.min(l.qty, byKey.get(lineKey(l.productId, l.size, l.color)) ?? 0) })).filter((l) => l.qty > 0));
  }

  async applyPromo(code: string): Promise<AddResult> {
    if (!this.isBuyer()) return { ok: false, reason: 'Sign in with a buyer account to use promo codes.' };
    return this.call(() => this.api.post<ServerCart>('/cart/promo', { code: code.trim().toUpperCase() }));
  }

  async clearPromo(): Promise<void> {
    if (this.isBuyer()) await this.call(() => this.api.delete<ServerCart>('/cart/promo'));
  }

  /** Re-read the bag (after checkout, or when prices may have changed). */
  async refresh(): Promise<void> {
    if (this.isBuyer()) await this.call(() => this.api.get<ServerCart>('/cart'));
  }

  /** Called after an order empties the bag on the server. */
  async clear(): Promise<void> {
    if (this.isBuyer()) await this.refresh();
    else this.guest.set([]);
  }

  deliveryPrice(option: DeliveryOption, subtotalAfterDiscount: number): number {
    return option.freeOver !== undefined && subtotalAfterDiscount >= option.freeOver ? 0 : option.price;
  }

  private async loadDelivery(): Promise<void> {
    try {
      this.deliveryOptions.set(await this.api.get<DeliveryOption[]>('/shipping/methods'));
    } catch {
      // Checkout shows a retry message if options are missing.
    }
  }

  private async syncAfterSignIn(): Promise<void> {
    const guestLines = untracked(this.guest);
    if (guestLines.length) {
      await this.call(() => this.api.post<ServerCart>('/cart/merge', { items: guestLines }));
      this.guest.set([]);
    } else await this.refresh();
  }

  private async call(fn: () => Promise<ServerCart>): Promise<AddResult> {
    this.busy.set(true);
    try {
      const cart = await fn();
      this.server.set(cart);
      // Bag responses carry live stock — keep the rest of the storefront in step.
      this.productsSvc.remember(...cart.items.map((i) => toProduct(i.product)));
      return { ok: true };
    } catch (err) {
      return failed(err);
    } finally {
      this.busy.set(false);
    }
  }
}
