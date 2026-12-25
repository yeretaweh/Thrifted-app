import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { BusinessDomainKey, SellerDomainView } from '../../core/models';
import { ShopStore, hostFor, lookFor, money } from '../../core/shop.store';
import { ProductArt } from '../../shared/product-art';

const DOMAIN_COPY: Record<BusinessDomainKey, { title: string; blurb: string }> = {
  catalog: { title: 'Catalog', blurb: 'Products, drops and inventory for this shop.' },
  orders: { title: 'Orders', blurb: 'Checkout, order history and fulfilment.' },
  payments: { title: 'Payments', blurb: 'Charging buyers and paying out the seller.' },
};

@Component({
  selector: 'app-studio',
  imports: [RouterLink, ProductArt],
  templateUrl: './studio.html',
})
export class Studio {
  readonly shop = inject(ShopStore);
  readonly hostFor = hostFor;
  readonly money = money;
  readonly lookFor = lookFor;
  readonly domainCopy = DOMAIN_COPY;

  readonly selectedDomain = signal<BusinessDomainKey | null>(null);

  readonly deployedCount = computed(
    () => this.shop.activeStore()?.domains.filter((d) => d.deployed && d.enabled).length ?? 0,
  );

  readonly revenue = computed(() =>
    this.shop.orders().filter((o) => o.status !== 'cancelled').reduce((sum, o) => sum + o.totalCents, 0),
  );

  readonly recentOrders = computed(() =>
    [...this.shop.orders()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6),
  );

  readonly inventory = computed(() =>
    [...this.shop.products()].sort((a, b) => a.stock - b.stock || a.name.localeCompare(b.name)),
  );

  constructor() {
    void this.shop.boot();
  }

  state(d: SellerDomainView): 'live' | 'idle' | 'off' {
    if (!d.enabled) return 'off';
    return d.deployed ? 'live' : 'idle';
  }

  stateLabel(d: SellerDomainView): string {
    const s = this.state(d);
    return s === 'live' ? 'Deployed' : s === 'idle' ? 'Not deployed' : 'Disabled';
  }

  stockLabel(stock: number): string {
    if (stock <= 0) return 'Sold out';
    if (stock === 1) return 'One of one';
    if (stock <= 2) return 'Low stock';
    return 'In stock';
  }

  productName(id: string): string {
    return this.shop.products().find((p) => p.id === id)?.name ?? 'Piece ' + id.slice(0, 8);
  }

  when(iso: string): string {
    if (!iso) return '—';
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }

  toggle(domain: BusinessDomainKey): void {
    this.selectedDomain.set(this.selectedDomain() === domain ? null : domain);
  }
}
