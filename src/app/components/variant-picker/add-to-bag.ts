import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Product } from '../../models/product';
import { AuthService } from '../../services/auth.service';
import { CartService } from '../../services/cart.service';
import { ProductService } from '../../services/product.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';
import { Icon } from '../icon/icon';
import { ColorSelector } from './color-selector';
import { SizeSelector } from './size-selector';

/** Colour, size and quantity selection plus Add to bag / wishlist actions. */
@Component({
  selector: 'app-add-to-bag',
  imports: [SizeSelector, ColorSelector, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block space-y-6' },
  template: `
    <app-color-selector [colors]="product().colors" [(selected)]="color" />
    <app-size-selector [product]="product()" [(selected)]="size" [error]="sizeError()" />

    @if (maxQty() > 1) {
      <div>
        <p class="mb-2.5 text-sm font-semibold">Quantity</p>
        <div class="inline-flex items-center rounded-full border border-neutral-300">
          <button type="button" (click)="qty.set(qty() - 1)" [disabled]="qty() <= 1" class="flex size-10 items-center justify-center disabled:opacity-30" aria-label="Decrease quantity">
            <app-icon name="minus" class="size-4" />
          </button>
          <span class="w-8 text-center text-sm font-semibold" aria-live="polite">{{ qty() }}</span>
          <button type="button" (click)="qty.set(qty() + 1)" [disabled]="qty() >= maxQty()" class="flex size-10 items-center justify-center disabled:opacity-30" aria-label="Increase quantity">
            <app-icon name="plus" class="size-4" />
          </button>
        </div>
      </div>
    }

    <div class="flex gap-3">
      @if (isSeller()) {
        <p class="flex-1 rounded-full bg-neutral-100 px-5 py-4 text-center text-sm text-neutral-600">Shopping is for buyer accounts</p>
      } @else if (soldOut()) {
        <button type="button" disabled class="btn-primary flex-1 py-4">Sold out</button>
      } @else {
        <button type="button" (click)="add()" class="btn-primary flex-1 py-4 text-[15px]">
          @if (justAdded()) {
            <app-icon name="check" class="size-5" /> Added to bag
          } @else {
            <app-icon name="bag" class="size-5" /> Add to bag
          }
        </button>
      }
      <button
        type="button"
        (click)="toggleWishlist()"
        class="flex size-[54px] shrink-0 items-center justify-center rounded-full border transition"
        [class]="saved() ? 'border-sale bg-red-50 text-sale' : 'border-neutral-300 hover:border-ink'"
        [attr.aria-pressed]="saved()"
        [attr.aria-label]="saved() ? 'Remove from wishlist' : 'Save to wishlist'"
      >
        <app-icon [name]="saved() ? 'heart-solid' : 'heart'" class="size-6" />
      </button>
    </div>
  `,
})
export class AddToBag {
  readonly product = input.required<Product>();
  readonly added = output<void>();

  private readonly cart = inject(CartService);
  private readonly productsSvc = inject(ProductService);
  private readonly wishlist = inject(WishlistService);
  private readonly ui = inject(UiService);
  private readonly auth = inject(AuthService);

  protected readonly size = signal<string | null>(null);
  protected readonly color = signal<string | null>(null);
  protected readonly qty = signal(1);
  protected readonly sizeError = signal(false);
  protected readonly justAdded = signal(false);

  /** Sellers and admins can browse but not buy. */
  protected readonly isSeller = computed(() => this.auth.role() === 'seller' || this.auth.role() === 'admin');
  protected readonly soldOut = computed(() => this.productsSvc.totalStock(this.product()) === 0);
  protected readonly saved = computed(() => this.wishlist.has(this.product().id));
  protected readonly maxQty = computed(() => {
    const s = this.size();
    if (!s) return 1;
    return Math.max(1, this.productsSvc.stockFor(this.product(), s) - this.cart.qtyInCart(this.product().id, s));
  });

  constructor() {
    // Reset selections whenever we move to another product; pre-select when there's only one choice.
    effect(() => {
      const p = this.product();
      untracked(() => {
        const inStock = p.sizes.filter((s) => s.stock > 0);
        this.size.set(inStock.length === 1 && p.sizes.length === 1 ? inStock[0].label : null);
        this.color.set(p.colors[0]?.name ?? null);
        this.qty.set(1);
        this.sizeError.set(false);
        this.justAdded.set(false);
      });
    });
    effect(() => {
      if (this.size()) untracked(() => this.sizeError.set(false));
    });
    effect(() => {
      const max = this.maxQty();
      untracked(() => this.qty() > max && this.qty.set(max));
    });
  }

  protected async add(): Promise<void> {
    const p = this.product();
    const size = this.size();
    if (!size) {
      this.sizeError.set(true);
      return;
    }
    const result = await this.cart.add(p, size, this.color() ?? p.colors[0].name, this.qty());
    if (!result.ok) {
      this.ui.toast(result.reason, { tone: 'error' });
      return;
    }
    this.justAdded.set(true);
    setTimeout(() => this.justAdded.set(false), 2000);
    this.qty.set(1);
    this.ui.toast(`Added to bag · ${size === 'One Size' ? p.title : size}`, { image: p.images[0].thumb, action: { label: 'View bag', link: '/cart' } });
    this.added.emit();
  }

  protected toggleWishlist(): void {
    const p = this.product();
    const nowSaved = this.wishlist.toggle(p.id);
    this.ui.toast(nowSaved ? 'Saved to your wishlist' : 'Removed from your wishlist', {
      tone: nowSaved ? 'success' : 'info',
      image: p.images[0].thumb,
      action: nowSaved ? { label: 'View', link: '/wishlist' } : undefined,
    });
  }
}
