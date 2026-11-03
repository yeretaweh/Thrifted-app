import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Avatar } from '../../components/avatar/avatar';
import { Icon } from '../../components/icon/icon';
import { SellersService } from '../../services/sellers.service';
import { ProductService } from '../../services/product.service';

@Component({
  selector: 'app-sellers',
  imports: [RouterLink, Icon, Avatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page pt-10">
      <p class="eyebrow">Our community</p>
      <h1 class="heading-display mt-1 text-5xl">Meet the sellers</h1>
      <p class="mt-2 max-w-2xl text-neutral-600">Independent thrifters, vintage dealers and resellers from across Ghana. Every seller is reviewed by our team before they can list.</p>
      <div class="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        @for (s of sellers(); track s.id) {
          <a [routerLink]="['/sellers', s.id]" class="group overflow-hidden rounded-2xl border border-neutral-200 transition hover:border-ink hover:shadow-lg">
            <img [src]="s.banner" alt="" loading="lazy" class="h-28 w-full object-cover" />
            <div class="relative px-5 pb-5">
              <app-avatar [src]="s.avatar" [name]="s.name" class="-mt-8 size-16 border-4 border-white text-xl" />
              <p class="mt-2 flex items-center gap-1 font-semibold">{{ s.name }} @if (s.verified) {<app-icon name="badge-check" class="size-4 text-sky-600" />}</p>
              <p class="flex items-center gap-1 text-xs text-neutral-500"><app-icon name="map-pin" class="size-3.5" /> {{ s.location }} · {{ s.specialty }}</p>
              <div class="mt-4 flex items-center gap-4 text-xs text-neutral-600">
                <span class="flex items-center gap-1"><app-icon name="star" class="size-3.5 text-amber-400" /><strong class="text-ink">{{ s.rating }}</strong></span>
                <span><strong class="text-ink">{{ s.sales.toLocaleString() }}</strong> sales</span>
                <span><strong class="text-ink">{{ listings(s.id) }}</strong> listings</span>
              </div>
            </div>
          </a>
        }
      </div>
    </section>
  `,
})
export class Sellers {
  private readonly productsSvc = inject(ProductService);
  protected readonly sellers = inject(SellersService).all;

  protected listings(id: string): number {
    return this.productsSvc.getAll().filter((p) => p.sellerId === id && this.productsSvc.totalStock(p) > 0).length;
  }
}
