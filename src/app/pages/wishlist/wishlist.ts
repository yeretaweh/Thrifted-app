import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { ProductCard } from '../../components/product-card/product-card';
import { ProductRail } from '../../components/product-rail/product-rail';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';
import { RecommendationService } from '../../services/recommendation.service';
import { WishlistService } from '../../services/wishlist.service';

@Component({
  selector: 'app-wishlist',
  imports: [RouterLink, ProductCard, ProductRail, Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page pt-8 sm:pt-12">
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="heading-display text-4xl sm:text-5xl">Wishlist</h1>
          <p class="mt-1 text-sm text-neutral-600">{{ wishlist.count() }} saved {{ wishlist.count() === 1 ? 'item' : 'items' }}</p>
        </div>
        @if (onSale()) {
          <p class="rounded-full bg-red-50 px-4 py-2 text-sm font-medium text-sale"><app-icon name="tag" class="mr-1 inline size-4 align-[-3px]" /> {{ onSale() }} of your saved items {{ onSale() === 1 ? 'is' : 'are' }} on sale</p>
        }
      </div>

      @if (items().length) {
        @if (soldOut()) {
          <p class="mt-6 rounded-xl bg-neutral-50 px-4 py-3 text-sm text-neutral-600">{{ soldOut() }} saved {{ soldOut() === 1 ? 'item has' : 'items have' }} sold out. Thrift pieces are often one of a kind — we've kept them here so you can find similar styles.</p>
        }
        <div class="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          @for (p of items(); track p.id) {
            <app-product-card [product]="p" />
          }
        </div>
        <p class="mt-8 text-sm text-neutral-600">Total value of saved items: <strong class="text-ink">{{ totalValue() | money }}</strong>. Tap <strong>Quick view</strong> to choose a size and add to bag.</p>
      } @else {
        <div class="mt-8 flex flex-col items-center rounded-3xl bg-paper px-6 py-20 text-center">
          <span class="flex size-16 items-center justify-center rounded-full bg-white shadow-sm"><app-icon name="heart" class="size-7" /></span>
          <h2 class="mt-6 text-2xl font-semibold">Nothing saved yet</h2>
          <p class="mt-2 max-w-sm text-neutral-600">Tap the heart on any item to save it here. We'll keep it safe while you decide.</p>
          <a routerLink="/collections/trending" class="btn-primary mt-8">Discover trending pieces</a>
        </div>
      }
    </section>
    <div class="container-page mt-20">
      <app-product-rail title="Recommended for you" eyebrow="Inspired by your wishlist" [products]="recommended()" />
    </div>
  `,
})
export class Wishlist {
  protected readonly wishlist = inject(WishlistService);
  private readonly productsSvc = inject(ProductService);
  private readonly reco = inject(RecommendationService);

  protected readonly items = this.wishlist.products;
  protected readonly onSale = computed(() => this.items().filter((p) => p.originalPrice && this.productsSvc.totalStock(p) > 0).length);
  protected readonly soldOut = computed(() => this.items().filter((p) => this.productsSvc.totalStock(p) === 0).length);
  protected readonly totalValue = computed(() => this.items().reduce((s, p) => s + p.price, 0));
  protected readonly recommended = computed(() => this.reco.recommend(10, this.wishlist.ids()).items);
}
