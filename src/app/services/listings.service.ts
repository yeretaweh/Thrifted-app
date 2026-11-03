import { computed, inject, Injectable, signal } from '@angular/core';
import { Condition, Department, Product, SizeSystem } from '../models/product';
import { AuthService, Result } from './auth.service';
import { InventoryService } from './inventory.service';
import { NotificationsService } from './notifications.service';
import { persistedSignal, readStore, storeKeys, writeStore } from './storage';

/** Seller edits applied on top of a listing. */
export interface ListingOverride {
  price?: number;
  /** `null` removes a previous markdown. */
  originalPrice?: number | null;
  /** Stock baseline per option, before sales are subtracted. */
  stock?: Record<string, number>;
  paused?: boolean;
}

/** A listing created in Seller Hub. Photos are stored as compressed data URLs. */
export interface CustomListing {
  id: string;
  sellerId: string;
  title: string;
  brand: string;
  department: Department;
  category: string;
  subcategories: string[];
  description: string;
  material: string;
  price: number;
  originalPrice?: number;
  condition: Condition;
  conditionNote: string;
  sizeSystem: SizeSystem;
  optionLabel: string;
  sizes: { label: string; stock: number }[];
  colors: string[];
  images: string[];
  specs: { label: string; value: string }[];
  createdAt: string;
}

const CUSTOM_KEY = 'custom_listings';

@Injectable({ providedIn: 'root' })
export class ListingsService {
  private readonly auth = inject(AuthService);
  private readonly inventory = inject(InventoryService);
  private readonly notifications = inject(NotificationsService);

  readonly overrides = persistedSignal<Record<string, ListingOverride>>('listing_overrides', {});
  /** Written manually (not via persistedSignal) so storage-quota errors can be reported. */
  private readonly customStore = signal<CustomListing[]>(readStore(CUSTOM_KEY, []));
  readonly custom = this.customStore.asReadonly();

  private readonly sellerId = computed(() => (this.auth.role() === 'seller' ? this.auth.user()?.sellerId : undefined));

  constructor() {
    window.addEventListener('storage', (e) => e.key === `taweh_${CUSTOM_KEY}` && this.customStore.set(readStore(CUSTOM_KEY, [])));
  }

  update(product: Product, patch: { price: number; originalPrice: number | null; stock: Record<string, number>; paused: boolean }): Result {
    if (!this.owns(product)) return { ok: false, error: 'You can only edit your own listings.' };
    if (!(patch.price > 0)) return { ok: false, error: 'Enter a valid price.' };
    if (patch.originalPrice != null && patch.originalPrice <= patch.price) {
      return { ok: false, error: 'The "was" price must be higher than the current price.' };
    }
    const stock: Record<string, number> = {};
    for (const [label, qty] of Object.entries(patch.stock)) {
      if (!Number.isInteger(qty) || qty < 0) return { ok: false, error: `Stock for ${label} must be a whole number.` };
      // Store a baseline so that "available" equals what the seller typed after past sales are subtracted.
      stock[label] = qty + this.inventory.soldCount(product.id, label);
    }
    this.overrides.update((o) => ({ ...o, [product.id]: { price: patch.price, originalPrice: patch.originalPrice, stock, paused: patch.paused } }));
    if (patch.price < product.price) this.notifyPriceDrop(product, patch.price);
    return { ok: true };
  }

  setPaused(product: Product, paused: boolean): Result {
    if (!this.owns(product)) return { ok: false, error: 'You can only edit your own listings.' };
    this.overrides.update((o) => ({ ...o, [product.id]: { ...o[product.id], paused } }));
    return { ok: true };
  }

  create(input: Omit<CustomListing, 'id' | 'sellerId' | 'createdAt'>): Result & { id?: string } {
    const sellerId = this.sellerId();
    if (!sellerId) return { ok: false, error: 'Only seller accounts can create listings.' };
    const slug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
    const listing: CustomListing = { ...input, id: `${slug}-${crypto.randomUUID().slice(0, 6)}`, sellerId, createdAt: new Date().toISOString() };
    const next = [...this.customStore(), listing];
    if (!writeStore(CUSTOM_KEY, next)) {
      return { ok: false, error: 'Your browser storage is full. Remove a photo or use smaller images and try again.' };
    }
    this.customStore.set(next);
    return { ok: true, id: listing.id };
  }

  remove(product: Product): Result {
    if (!this.owns(product) || !product.custom) return { ok: false, error: 'Only listings you created can be deleted.' };
    const next = this.customStore().filter((l) => l.id !== product.id);
    writeStore(CUSTOM_KEY, next);
    this.customStore.set(next);
    return { ok: true };
  }

  private owns(product: Product): boolean {
    return !!this.sellerId() && product.sellerId === this.sellerId();
  }

  /** Lets everyone who saved this item know (if they've opted in to price-drop alerts). */
  private notifyPriceDrop(product: Product, newPrice: number): void {
    for (const key of storeKeys('wishlist:')) {
      const ids = readStore<string[]>(key, []);
      if (ids.includes(product.id)) {
        this.notifications.notify(key.slice('wishlist:'.length), {
          type: 'price',
          title: 'Price drop on your wishlist',
          body: `${product.brand} ${product.title} is now GH₵${newPrice.toLocaleString()} (was GH₵${product.price.toLocaleString()}).`,
          link: `/products/${product.id}`,
        });
      }
    }
  }
}
