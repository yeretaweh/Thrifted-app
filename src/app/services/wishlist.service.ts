import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api } from '../core/api';
import { AuthService } from './auth.service';
import { ProductService } from './product.service';
import { persistedSignal } from './storage';

/**
 * Saved items. Guests save on this device; signed-in shoppers' wishlists live
 * on the server (that's what lets price-drop alerts reach them). A guest list
 * is merged in on sign-in.
 */
@Injectable({ providedIn: 'root' })
export class WishlistService {
  private readonly api = inject(Api);
  private readonly productsSvc = inject(ProductService);
  private readonly auth = inject(AuthService);
  private readonly guest = persistedSignal<string[]>('wishlist', []);
  private readonly saved = signal<string[]>([]);

  readonly ids = computed(() => (this.auth.isLoggedIn() ? this.saved() : this.guest()));

  constructor() {
    effect(() => {
      const user = this.auth.user();
      untracked(() => {
        if (!user) {
          this.saved.set([]);
          return;
        }
        const pending = this.guest();
        const load = pending.length ? this.api.post<string[]>('/wishlist/merge', { productIds: pending }) : this.api.get<string[]>('/wishlist/ids');
        load.then((ids) => {
          this.saved.set(ids);
          if (pending.length) this.guest.set([]);
        }).catch(() => undefined);
      });
    });
  }

  private readonly idSet = computed(() => new Set(this.ids()));
  readonly products = computed(() => this.productsSvc.findMany(this.ids()));
  readonly count = computed(() => this.ids().length);

  has(id: string): boolean {
    return this.idSet().has(id);
  }

  /** Returns true when the item is now saved. Updates optimistically and rolls back on failure. */
  toggle(id: string): boolean {
    const saved = this.has(id);
    if (!this.auth.isLoggedIn()) {
      this.guest.update((ids) => (saved ? ids.filter((i) => i !== id) : [id, ...ids]));
      return !saved;
    }
    const before = this.saved();
    this.saved.set(saved ? before.filter((i) => i !== id) : [id, ...before]);
    (saved ? this.api.delete<string[]>(`/wishlist/${id}`) : this.api.put<string[]>(`/wishlist/${id}`)).then((ids) => this.saved.set(ids)).catch(() => this.saved.set(before));
    return !saved;
  }

  remove(id: string): void {
    if (this.has(id)) this.toggle(id);
  }
}
