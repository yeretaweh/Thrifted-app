import { Injectable } from '@angular/core';
import { persistedSignal } from './storage';

/**
 * Tracks units sold through checkout so stock levels (and "Sold out" states)
 * stay accurate across the marketplace after a purchase.
 */
@Injectable({ providedIn: 'root' })
export class InventoryService {
  /** `${productId}|${size}` → units sold. */
  readonly sold = persistedSignal<Record<string, number>>('sold', {});

  soldCount(productId: string, size: string): number {
    return this.sold()[`${productId}|${size}`] ?? 0;
  }

  recordSale(lines: { productId: string; size: string; qty: number }[]): void {
    this.sold.update((current) => {
      const next = { ...current };
      for (const l of lines) {
        const key = `${l.productId}|${l.size}`;
        next[key] = (next[key] ?? 0) + l.qty;
      }
      return next;
    });
  }
}
