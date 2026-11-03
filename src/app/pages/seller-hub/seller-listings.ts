import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { Modal } from '../../components/modal/modal';
import { Product } from '../../models/product';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { ListingsService } from '../../services/listings.service';
import { ProductService } from '../../services/product.service';
import { UiService } from '../../services/ui.service';

type Listing = Product & { paused: boolean };

interface EditState {
  product: Listing;
  price: number;
  originalPrice: number | null;
  stock: Record<string, number>;
  paused: boolean;
  error: string;
}

@Component({
  selector: 'app-seller-listings',
  imports: [RouterLink, FormsModule, MoneyPipe, Icon, Modal, ConditionBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './seller-listings.html',
})
export class SellerListings {
  private readonly auth = inject(AuthService);
  protected readonly products = inject(ProductService);
  private readonly listings = inject(ListingsService);
  private readonly ui = inject(UiService);

  protected readonly query = signal('');
  protected readonly filter = signal<'all' | 'active' | 'paused' | 'sold-out'>('all');
  protected readonly editing = signal<EditState | null>(null);

  private readonly mine = computed(() => this.products.forSeller(this.auth.user()?.sellerId ?? ''));
  protected readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    return this.mine().filter((p) => {
      if (q && !`${p.title} ${p.brand}`.toLowerCase().includes(q)) return false;
      const sold = this.products.totalStock(p) === 0;
      switch (this.filter()) {
        case 'active': return !p.paused && !sold;
        case 'paused': return p.paused;
        case 'sold-out': return sold;
        default: return true;
      }
    });
  });
  protected readonly counts = computed(() => ({
    all: this.mine().length,
    active: this.mine().filter((p) => !p.paused && this.products.totalStock(p) > 0).length,
    paused: this.mine().filter((p) => p.paused).length,
    'sold-out': this.mine().filter((p) => this.products.totalStock(p) === 0).length,
  }));
  protected readonly filters = [
    { id: 'all' as const, label: 'All' },
    { id: 'active' as const, label: 'Active' },
    { id: 'paused' as const, label: 'Paused' },
    { id: 'sold-out' as const, label: 'Sold out' },
  ];

  protected edit(p: Listing): void {
    this.editing.set({
      product: p,
      price: p.price,
      originalPrice: p.originalPrice ?? null,
      stock: Object.fromEntries(p.sizes.map((s) => [s.label, s.stock])),
      paused: p.paused,
      error: '',
    });
  }

  protected patch(patch: Partial<EditState>): void {
    this.editing.update((e) => (e ? { ...e, ...patch, error: '' } : e));
  }

  protected setStock(label: string, value: number): void {
    this.editing.update((e) => (e ? { ...e, stock: { ...e.stock, [label]: Number(value) }, error: '' } : e));
  }

  protected save(): void {
    const e = this.editing();
    if (!e) return;
    const result = this.listings.update(e.product, {
      price: Number(e.price),
      originalPrice: e.originalPrice ? Number(e.originalPrice) : null,
      stock: e.stock,
      paused: e.paused,
    });
    if (!result.ok) {
      this.patch({});
      this.editing.update((x) => (x ? { ...x, error: result.error } : x));
      return;
    }
    this.editing.set(null);
    this.ui.toast(e.price < e.product.price ? 'Listing updated — shoppers who saved it will be told about the price drop.' : 'Listing updated');
  }

  protected togglePause(p: Listing): void {
    const result = this.listings.setPaused(p, !p.paused);
    if (result.ok) this.ui.toast(p.paused ? 'Listing is live again' : 'Listing paused — it is hidden from shoppers', { tone: 'info' });
  }

  protected remove(p: Listing): void {
    if (!confirm(`Delete "${p.title}"? This can't be undone.`)) return;
    const result = this.listings.remove(p);
    this.ui.toast(result.ok ? 'Listing deleted' : result.error, { tone: result.ok ? 'info' : 'error' });
  }
}
