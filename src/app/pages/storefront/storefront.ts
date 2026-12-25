import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ProductView } from '../../core/models';
import { ShopStore, hostFor, lookFor, money, sizeFor } from '../../core/shop.store';
import { ProductArt } from '../../shared/product-art';

type Availability = 'all' | 'in-stock' | 'low' | 'sold-out';
type Sort = 'newest' | 'price-asc' | 'price-desc';

@Component({
  selector: 'app-storefront',
  imports: [FormsModule, RouterLink, ProductArt],
  templateUrl: './storefront.html',
})
export class Storefront {
  readonly shop = inject(ShopStore);
  readonly lookFor = lookFor;
  readonly hostFor = hostFor;
  readonly money = money;
  readonly sizeFor = sizeFor;

  readonly availabilityOptions: Array<{ key: Availability; label: string }> = [
    { key: 'all', label: 'Everything' },
    { key: 'in-stock', label: 'In stock' },
    { key: 'low', label: 'Low stock' },
    { key: 'sold-out', label: 'Sold out' },
  ];

  readonly query = signal('');
  readonly category = signal('all');
  readonly condition = signal('all');
  readonly availability = signal<Availability>('all');
  readonly sort = signal<Sort>('newest');

  readonly categories = computed(() => {
    const set = new Set(this.shop.products().map((p) => lookFor(p).category));
    return ['all', ...[...set].sort()];
  });

  readonly conditions = computed(() => {
    const order = ['Deadstock', 'Excellent', 'Good', 'Pre-loved', 'Loved'];
    const set = new Set(this.shop.products().map((p) => lookFor(p).condition));
    return ['all', ...order.filter((c) => set.has(c))];
  });

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const cat = this.category();
    const cond = this.condition();
    const avail = this.availability();
    const list = this.shop.products().filter((p) => {
      const look = lookFor(p);
      if (q && !`${p.name} ${p.description ?? ''} ${p.sku ?? ''} ${look.category}`.toLowerCase().includes(q)) return false;
      if (cat !== 'all' && look.category !== cat) return false;
      if (cond !== 'all' && look.condition !== cond) return false;
      if (avail === 'in-stock' && p.stock <= 0) return false;
      if (avail === 'low' && (p.stock <= 0 || p.stock > 2)) return false;
      if (avail === 'sold-out' && p.stock > 0) return false;
      return true;
    });
    const sort = this.sort();
    return [...list].sort((a, b) => {
      if (sort === 'price-asc') return a.priceCents - b.priceCents;
      if (sort === 'price-desc') return b.priceCents - a.priceCents;
      return b.createdAt.localeCompare(a.createdAt);
    });
  });

  readonly piecesInStock = computed(() => this.shop.products().reduce((n, p) => n + p.stock, 0));
  readonly deployedCount = computed(() => this.shop.activeStore()?.domains.filter((d) => d.deployed && d.enabled).length ?? 0);
  readonly heroPieces = computed(() => this.shop.products().slice(0, 3));

  readonly added = signal<string | null>(null);

  constructor() {
    void this.shop.boot();
  }

  stockLabel(p: ProductView): string {
    if (p.stock <= 0) return 'Sold out';
    if (p.stock === 1) return 'One of one';
    if (p.stock <= 2) return `Only ${p.stock} left`;
    return `${p.stock} in stock`;
  }

  canAdd(p: ProductView): boolean {
    return p.stock > this.shop.quantityInBag(p.id);
  }

  add(p: ProductView, openBag = false): void {
    if (!this.shop.addToBag(p)) return;
    this.added.set(p.id);
    setTimeout(() => {
      if (this.added() === p.id) this.added.set(null);
    }, 1400);
    if (openBag) {
      this.shop.quickViewId.set(null);
      this.shop.bagOpen.set(true);
    }
  }

  open(p: ProductView): void {
    this.shop.quickViewId.set(p.id);
  }

  resetFilters(): void {
    this.query.set('');
    this.category.set('all');
    this.condition.set('all');
    this.availability.set('all');
  }

  async choose(slug: string): Promise<void> {
    this.resetFilters();
    await this.shop.selectStore(slug);
  }
}
