import { computed, inject, Injectable } from '@angular/core';
import { Product } from '../models/product';
import { AuthService } from './auth.service';
import { CartService } from './cart.service';
import { ProductService } from './product.service';
import { RecentlyViewedService } from './recently-viewed.service';
import { WishlistService } from './wishlist.service';

export interface Recommendations {
  items: Product[];
  /** False when we have no browsing history and fall back to popular items. */
  personalised: boolean;
}

/**
 * Builds a lightweight taste profile from what the shopper has viewed, saved
 * and bagged, then ranks unseen, in-stock items against it.
 */
@Injectable({ providedIn: 'root' })
export class RecommendationService {
  private readonly productsSvc = inject(ProductService);
  private readonly recent = inject(RecentlyViewedService);
  private readonly wishlist = inject(WishlistService);
  private readonly cart = inject(CartService);
  private readonly auth = inject(AuthService);

  private readonly profile = computed(() => {
    const signals: [Product, number][] = [
      ...this.recent.products().map((p, i) => [p, Math.max(0.4, 1 - i * 0.08)] as [Product, number]),
      ...this.wishlist.products().map((p) => [p, 1.6] as [Product, number]),
      ...this.cart.lines().map((l) => [l.product, 2] as [Product, number]),
    ];
    const cat = new Map<string, number>();
    const brand = new Map<string, number>();
    const dept = new Map<string, number>();
    const type = new Map<string, number>();
    let priceSum = 0;
    let weightSum = 0;
    for (const [p, w] of signals) {
      const add = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + w);
      add(cat, `${p.department}/${p.category}`);
      add(brand, p.brand);
      add(dept, p.department);
      add(type, p.type);
      priceSum += p.price * w;
      weightSum += w;
    }
    return { cat, brand, dept, type, avgPrice: weightSum ? priceSum / weightSum : 0, size: signals.length };
  });

  recommend(limit = 12, excludeIds: string[] = []): Recommendations {
    const profile = this.profile();
    const exclude = new Set([...excludeIds, ...this.cart.lines().map((l) => l.productId), ...this.recent.ids().slice(0, 6)]);
    const pool = this.productsSvc.getAll().filter((p) => !exclude.has(p.id) && this.productsSvc.stockStatus(p) !== 'sold-out');

    // Shoppers can say which department they mostly shop in (account settings).
    const preferred = this.auth.user()?.preferences.preferredDepartment;
    const deptBoost = (dept: string) => (preferred && preferred !== 'all' && dept === preferred ? 1 : 0);
    if (!profile.size) {
      return { items: [...pool].sort((a, b) => b.popularity / 100 + deptBoost(b.department) * 2 - (a.popularity / 100 + deptBoost(a.department) * 2)).slice(0, limit), personalised: !!deptBoost(preferred ?? '') };
    }

    const scored = pool.map((p) => {
      let score = (profile.cat.get(`${p.department}/${p.category}`) ?? 0) * 3;
      score += (profile.type.get(p.type) ?? 0) * 1.5;
      score += (profile.brand.get(p.brand) ?? 0) * 2;
      score += (profile.dept.get(p.department) ?? 0) * 0.8;
      if (profile.avgPrice) score += 1.5 * (1 - Math.min(1, Math.abs(p.price - profile.avgPrice) / profile.avgPrice));
      score += p.popularity / 100 + deptBoost(p.department) * 2;
      return { p, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return { items: scored.slice(0, limit).map((s) => s.p), personalised: true };
  }
}
