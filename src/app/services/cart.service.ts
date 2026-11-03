import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { Product } from '../models/product';
import { AuthService } from './auth.service';
import { ProductService } from './product.service';
import { readStore, removeStore, scopedSignal } from './storage';

interface StoredLine {
  productId: string;
  size: string;
  color: string;
  qty: number;
}

export interface CartLine extends StoredLine {
  key: string;
  product: Product;
  /** Units currently available in this size (may have changed since it was added). */
  available: number;
  lineTotal: number;
}

export interface PromoCode {
  code: string;
  percent: number;
  description: string;
  minSubtotal?: number;
}

export const PROMO_CODES: PromoCode[] = [
  { code: 'THRIFT10', percent: 10, description: '10% off your order' },
  { code: 'WELCOME15', percent: 15, description: '15% off orders over GH₵400', minSubtotal: 400 },
  { code: 'SNEAKERS20', percent: 20, description: '20% off orders over GH₵1,000', minSubtotal: 1000 },
];

export const FREE_DELIVERY_THRESHOLD = 500;

export interface DeliveryOption {
  id: 'standard' | 'express' | 'pickup';
  label: string;
  detail: string;
  price: number;
  /** Business days, inclusive range. */
  days: [number, number];
}

export const DELIVERY_OPTIONS: DeliveryOption[] = [
  { id: 'standard', label: 'Standard delivery', detail: 'Nationwide via courier', price: 35, days: [2, 4] },
  { id: 'express', label: 'Express delivery', detail: 'Greater Accra & Kumasi only', price: 60, days: [1, 1] },
  { id: 'pickup', label: 'Collect from seller hub', detail: 'Free · Accra, Kumasi or Takoradi', price: 0, days: [1, 2] },
];

export type AddResult = { ok: true } | { ok: false; reason: string };

const lineKey = (productId: string, size: string, color: string) => `${productId}|${size}|${color}`;

@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly productsSvc = inject(ProductService);
  private readonly auth = inject(AuthService);
  /** Each account has its own bag; guests use a device bag that merges in on sign-in. */
  private readonly stored = scopedSignal<StoredLine[]>(() => (this.auth.user() ? `cart:${this.auth.user()!.email}` : 'cart'), []);
  readonly promo = scopedSignal<string | null>(() => (this.auth.user() ? `promo:${this.auth.user()!.email}` : 'promo'), null);

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (!user) return;
      untracked(() => {
        const guest = readStore<StoredLine[]>('cart', []);
        if (!guest.length) return;
        const key = (l: StoredLine) => lineKey(l.productId, l.size, l.color);
        this.stored.update((mine) => [...mine, ...guest.filter((g) => !mine.some((m) => key(m) === key(g)))]);
        removeStore('cart');
      });
    });
  }

  readonly lines = computed<CartLine[]>(() =>
    this.stored().flatMap((l) => {
      const product = this.productsSvc.findById(l.productId);
      if (!product) return [];
      const available = this.productsSvc.stockFor(product, l.size);
      return [{ ...l, key: lineKey(l.productId, l.size, l.color), product, available, lineTotal: product.price * l.qty }];
    }),
  );

  readonly count = computed(() => this.lines().reduce((s, l) => s + l.qty, 0));
  readonly subtotal = computed(() => this.lines().reduce((s, l) => s + l.lineTotal, 0));
  /** Lines that can't be bought as-is because stock dropped. */
  readonly problems = computed(() => this.lines().filter((l) => l.qty > l.available));
  /** Savings against original prices — shown to reinforce the value of buying pre-loved. */
  readonly savings = computed(() =>
    this.lines().reduce((s, l) => s + ((l.product.originalPrice ?? l.product.price) - l.product.price) * l.qty, 0),
  );

  readonly promoCode = computed(() => PROMO_CODES.find((p) => p.code === this.promo()) ?? null);
  readonly discount = computed(() => {
    const promo = this.promoCode();
    if (!promo || this.subtotal() < (promo.minSubtotal ?? 0)) return 0;
    return Math.round(this.subtotal() * promo.percent) / 100;
  });

  has(productId: string): boolean {
    return this.stored().some((l) => l.productId === productId);
  }

  qtyInCart(productId: string, size: string): number {
    return this.stored()
      .filter((l) => l.productId === productId && l.size === size)
      .reduce((s, l) => s + l.qty, 0);
  }

  add(product: Product, size: string, color: string, qty = 1): AddResult {
    if (this.auth.role() === 'seller') return { ok: false, reason: 'Seller accounts can’t make purchases. Sign in with a buyer account to shop.' };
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
    this.stored.update((lines) => {
      const existing = lines.find((l) => lineKey(l.productId, l.size, l.color) === key);
      return existing
        ? lines.map((l) => (l === existing ? { ...l, qty: l.qty + qty } : l))
        : [...lines, { productId: product.id, size, color, qty }];
    });
    return { ok: true };
  }

  setQty(key: string, qty: number): void {
    const line = this.lines().find((l) => l.key === key);
    if (!line) return;
    const otherSameSize = this.qtyInCart(line.productId, line.size) - line.qty;
    const clamped = Math.max(1, Math.min(qty, line.available - otherSameSize));
    this.stored.update((lines) => lines.map((l) => (lineKey(l.productId, l.size, l.color) === key ? { ...l, qty: clamped } : l)));
  }

  remove(key: string): void {
    this.stored.update((lines) => lines.filter((l) => lineKey(l.productId, l.size, l.color) !== key));
  }

  /** Trim quantities to what's available and drop sold-out lines. */
  fixProblems(): void {
    const byKey = new Map(this.lines().map((l) => [l.key, l.available]));
    this.stored.update((lines) =>
      lines
        .map((l) => ({ ...l, qty: Math.min(l.qty, byKey.get(lineKey(l.productId, l.size, l.color)) ?? 0) }))
        .filter((l) => l.qty > 0),
    );
  }

  applyPromo(code: string): AddResult {
    const promo = PROMO_CODES.find((p) => p.code === code.trim().toUpperCase());
    if (!promo) return { ok: false, reason: "That code isn't valid." };
    if (promo.minSubtotal && this.subtotal() < promo.minSubtotal) {
      return { ok: false, reason: `${promo.code} needs a subtotal of at least GH₵${promo.minSubtotal}.` };
    }
    this.promo.set(promo.code);
    return { ok: true };
  }

  clearPromo(): void {
    this.promo.set(null);
  }

  clear(): void {
    this.stored.set([]);
    this.promo.set(null);
  }
}
