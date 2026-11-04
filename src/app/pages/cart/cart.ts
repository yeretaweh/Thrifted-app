import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { ProductRail } from '../../components/product-rail/product-rail';
import { SmartImg } from '../../components/smart-img/smart-img';
import { SellersService } from '../../services/sellers.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { CartLine, CartService } from '../../services/cart.service';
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
  protected readonly auth = inject(AuthService);
  protected readonly promoHint = 'THRIFT10';
  protected readonly freeThreshold = computed(() => this.cart.freeDeliveryThreshold());
  protected readonly standardPrice = computed(() => this.cart.standardDelivery()?.price ?? 35);

  protected readonly afterDiscount = computed(() => this.cart.subtotal() - this.cart.discount());
  protected readonly toFree = computed(() => Math.max(0, this.freeThreshold() - this.afterDiscount()));
  protected readonly freeProgress = computed(() => Math.min(100, (this.afterDiscount() / this.freeThreshold()) * 100));
  /** Promo is saved on the bag but doesn't qualify right now (the API explains why). */
  protected readonly promoInactive = computed(() => this.cart.promoCode()?.active === false);
  protected readonly recommended = computed(() => this.reco.recommend(10).items);

  protected sellerName(id: string): string {
    return this.sellersSvc.byId(id)?.name ?? '';
  }

  protected async applyPromo(): Promise<void> {
    const result = await this.cart.applyPromo(this.promoInput());
    if (result.ok) {
      this.promoError.set('');
      this.promoInput.set('');
      this.ui.toast(`Promo code ${this.cart.promo()} applied`);
    } else {
      this.promoError.set(result.reason);
    }
  }

  protected async moveToWishlist(line: CartLine): Promise<void> {
    if (!this.wishlist.has(line.productId)) this.wishlist.toggle(line.productId);
    await this.cart.remove(line.key);
    this.ui.toast('Moved to your wishlist', { image: line.product.images[0].thumb, action: { label: 'View', link: '/wishlist' } });
  }

  protected async remove(line: CartLine): Promise<void> {
    await this.cart.remove(line.key);
    this.ui.toast(`Removed ${line.product.title}`, { tone: 'info' });
  }
}
