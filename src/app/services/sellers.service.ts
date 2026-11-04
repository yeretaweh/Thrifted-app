import { computed, inject, Injectable, signal } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Seller } from '../models/product';

export type ShopProfilePatch = Partial<Pick<Seller, 'name' | 'bio' | 'location' | 'specialty' | 'responseTime'>>;

/** Shop directory and profiles from the API. */
@Injectable({ providedIn: 'root' })
export class SellersService {
  private readonly api = inject(Api);
  private readonly list = signal<Seller[]>([]);
  readonly ready: Promise<void> = this.reload();

  readonly all = this.list.asReadonly();
  private readonly byIdMap = computed(() => new Map(this.all().map((s) => [s.id, s])));

  async reload(): Promise<void> {
    try {
      this.list.set(await this.api.get<Seller[]>('/sellers'));
    } catch {
      // The storefront still works; shop names fall back to placeholders.
    }
  }

  byId(id: string | null | undefined): Seller | undefined {
    return id ? this.byIdMap().get(id) : undefined;
  }

  /** Edit the signed-in seller's own shop. */
  async update(patch: ShopProfilePatch): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      const shop = await this.api.patch<Seller>('/sellers/me/profile', patch);
      this.upsert(shop);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  /** Refresh one shop (e.g. a newly registered seller's own). */
  async load(id: string): Promise<Seller | undefined> {
    try {
      const shop = await this.api.get<Seller>(`/sellers/${encodeURIComponent(id)}`);
      this.upsert(shop);
      return shop;
    } catch {
      return undefined;
    }
  }

  private upsert(shop: Seller): void {
    this.list.update((l) => (l.some((s) => s.id === shop.id) ? l.map((s) => (s.id === shop.id ? shop : s)) : [...l, shop]));
  }
}
