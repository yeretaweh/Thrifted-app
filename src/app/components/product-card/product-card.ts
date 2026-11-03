import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Product } from '../../models/product';
import { SellersService } from '../../services/sellers.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';
import { ConditionBadge } from '../condition-badge/condition-badge';
import { Icon } from '../icon/icon';
import { RatingStars } from '../rating-stars/rating-stars';
import { SmartImg } from '../smart-img/smart-img';

const NEW_WINDOW = 7 * 86_400_000;

@Component({
  selector: 'app-product-card',
  imports: [RouterLink, SmartImg, Icon, MoneyPipe, ConditionBadge, RatingStars],
  templateUrl: './product-card.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
})
export class ProductCard {
  readonly product = input.required<Product>();
  readonly eager = input(false);

  private readonly productsSvc = inject(ProductService);
  private readonly wishlist = inject(WishlistService);
  private readonly ui = inject(UiService);

  protected readonly status = computed(() => this.productsSvc.stockStatus(this.product()));
  protected readonly stock = computed(() => this.productsSvc.totalStock(this.product()));
  protected readonly discount = computed(() => this.productsSvc.discountPercent(this.product()));
  protected readonly saved = computed(() => this.wishlist.has(this.product().id));
  private readonly sellersSvc = inject(SellersService);
  protected readonly seller = computed(() => this.sellersSvc.byId(this.product().sellerId));
  protected readonly isNew = computed(() => Date.now() - this.product().listedAt.getTime() < NEW_WINDOW);
  protected readonly hoverImage = computed(() => this.product().images[1]?.card);
  protected readonly sizes = computed(() => this.product().sizes.slice(0, 6));
  protected readonly moreSizes = computed(() => Math.max(0, this.product().sizes.length - 6));

  protected toggleWishlist(): void {
    const p = this.product();
    const nowSaved = this.wishlist.toggle(p.id);
    this.ui.toast(nowSaved ? 'Saved to your wishlist' : 'Removed from your wishlist', {
      tone: nowSaved ? 'success' : 'info',
      image: p.images[0].thumb,
      action: nowSaved ? { label: 'View', link: '/wishlist' } : undefined,
    });
  }

  protected quickView(): void {
    this.ui.openQuickView(this.product().id);
  }
}
