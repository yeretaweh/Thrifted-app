import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { AuthService } from './auth.service';
import { ProductService } from './product.service';
import { readStore, removeStore, scopedSignal } from './storage';

@Injectable({ providedIn: 'root' })
export class WishlistService {
  private readonly productsSvc = inject(ProductService);
  private readonly auth = inject(AuthService);
  /** Stored per account (`wishlist:<email>`) so price-drop alerts reach the right person. */
  readonly ids = scopedSignal<string[]>(() => (this.auth.user() ? `wishlist:${this.auth.user()!.email}` : 'wishlist'), []);

  constructor() {
    effect(() => {
      if (!this.auth.user()) return;
      untracked(() => {
        const guest = readStore<string[]>('wishlist', []);
        if (!guest.length) return;
        this.ids.update((mine) => [...mine, ...guest.filter((id) => !mine.includes(id))]);
        removeStore('wishlist');
      });
    });
  }

  private readonly idSet = computed(() => new Set(this.ids()));
  readonly products = computed(() => this.productsSvc.findMany(this.ids()));
  readonly count = computed(() => this.ids().length);

  has(id: string): boolean {
    return this.idSet().has(id);
  }

  /** Returns true when the item is now saved. */
  toggle(id: string): boolean {
    const saved = this.has(id);
    this.ids.update((ids) => (saved ? ids.filter((i) => i !== id) : [id, ...ids]));
    return !saved;
  }

  remove(id: string): void {
    this.ids.update((ids) => ids.filter((i) => i !== id));
  }
}
