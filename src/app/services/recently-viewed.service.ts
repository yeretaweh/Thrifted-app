import { computed, inject, Injectable } from '@angular/core';
import { ProductService } from './product.service';
import { persistedSignal } from './storage';

const MAX = 16;

@Injectable({ providedIn: 'root' })
export class RecentlyViewedService {
  private readonly productsSvc = inject(ProductService);
  readonly ids = persistedSignal<string[]>('recent', []);
  readonly products = computed(() => this.productsSvc.findMany(this.ids()));

  track(id: string): void {
    this.ids.update((ids) => [id, ...ids.filter((i) => i !== id)].slice(0, MAX));
  }

  clear(): void {
    this.ids.set([]);
  }
}
