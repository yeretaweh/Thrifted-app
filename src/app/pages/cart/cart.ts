import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { ProductRail } from '../../components/product-rail/product-rail';
import { SmartImg } from '../../components/smart-img/smart-img';
import { SellersService } from '../../services/sellers.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { CartLine, CartService, DELIVERY_OPTIONS, FREE_DELIVERY_THRESHOLD, PROMO_CODES } from '../../services/cart.service';
import { RecommendationService } from '../../services/recommendation.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';

@Component({
  selector: 'app-cart',
  imports: [RouterLink, FormsModule, MoneyPipe, SmartImg, Icon, ConditionBadge, ProductRail],
  templateUrl: './cart.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Cart {
  /** Rendered inside the account dashboard: no page container or recommendations rail. */
  readonly embedded = input(false);
  protected readonly cart = inject(CartService);
  private readonly wishlist = inject(WishlistService);
  private readonly ui = inject(UiService);
  private readonly reco = inject(RecommendationService);
  private readonly sellersSvc = inject(SellersService);

  protected readonly promoInput = signal('');
  protected readonly promoError = signal('');
  protected readonly promoHint = PROMO_CODES[0].code;
  protected readonly freeThreshold = FREE_DELIVERY_THRESHOLD;
  protected readonly standardPrice = DELIVERY_OPTIONS[0].price;

  protected readonly afterDiscount = computed(() => this.cart.subtotal() - this.cart.discount());
  protected readonly toFree = computed(() => Math.max(0, FREE_DELIVERY_THRESHOLD - this.afterDiscount()));
  protected readonly freeProgress = computed(() => Math.min(100, (this.afterDiscount() / FREE_DELIVERY_THRESHOLD) * 100));
  /** Promo is applied but the subtotal has dropped below its minimum. */
  protected readonly promoInactive = computed(() => !!this.cart.promoCode() && this.cart.discount() === 0);
  protected readonly recommended = computed(() => this.reco.recommend(10).items);

  protected sellerName(id: string): string {
    return this.sellersSvc.byId(id)?.name ?? '';
  }

  protected applyPromo(): void {
    const result = this.cart.applyPromo(this.promoInput());
    if (result.ok) {
      this.promoError.set('');
      this.promoInput.set('');
      this.ui.toast(`Promo code ${this.cart.promo()} applied`);
    } else {
      this.promoError.set(result.reason);
    }
  }

  protected moveToWishlist(line: CartLine): void {
    if (!this.wishlist.has(line.productId)) this.wishlist.toggle(line.productId);
    this.cart.remove(line.key);
    this.ui.toast('Moved to your wishlist', { image: line.product.images[0].thumb, action: { label: 'View', link: '/wishlist' } });
  }

  protected remove(line: CartLine): void {
    this.cart.remove(line.key);
    this.ui.toast(`Removed ${line.product.title}`, { tone: 'info' });
  }
}
