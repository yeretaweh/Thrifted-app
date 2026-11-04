import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { Product } from '../../models/product';
import { MoneyPipe } from '../../pipes/money.pipe';
import { CartService } from '../../services/cart.service';
import { ProductService } from '../../services/product.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';

/** Wishlist as a list with option pickers so items can go straight into the bag. */
@Component({
  selector: 'app-account-wishlist',
  imports: [RouterLink, MoneyPipe, Icon, ConditionBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="heading-display text-4xl">Wishlist</h1>
        <p class="mt-1 text-sm text-neutral-600">{{ wishlist.count() }} saved {{ wishlist.count() === 1 ? 'item' : 'items' }} · we'll let you know when prices drop.</p>
      </div>
      @if (wishlist.count()) {
        <a routerLink="/wishlist" class="text-sm font-semibold underline underline-offset-4">Grid view</a>
      }
    </div>

    <ul class="mt-6 divide-y divide-neutral-200 rounded-2xl border border-neutral-200">
      @for (p of wishlist.products(); track p.id) {
        @let sold = products.totalStock(p) === 0;
        <li class="flex flex-wrap items-center gap-4 p-4 sm:flex-nowrap">
          <a [routerLink]="['/products', p.id]" class="w-20 shrink-0"><img [src]="p.images[0].thumb" [alt]="p.title" class="aspect-[4/5] w-full rounded-lg object-cover" [class.grayscale]="sold" /></a>
          <div class="min-w-0 flex-1">
            <p class="eyebrow">{{ p.brand }}</p>
            <a [routerLink]="['/products', p.id]" class="font-medium hover:underline">{{ p.title }}</a>
            <div class="mt-1 flex flex-wrap items-center gap-2 text-sm">
              <span class="font-semibold" [class.text-sale]="p.originalPrice">{{ p.price | money }}</span>
              @if (p.originalPrice) {
                <span class="text-xs text-neutral-400 line-through">{{ p.originalPrice | money }}</span>
              }
              <app-condition-badge [condition]="p.condition" />
              @if (sold) {
                <span class="text-xs font-semibold text-neutral-500">Sold out</span>
              }
            </div>
          </div>
          <div class="flex w-full items-center gap-2 sm:w-auto">
            @if (!sold) {
              <label class="sr-only" [for]="'opt-' + p.id">{{ p.optionLabel }}</label>
              <select [id]="'opt-' + p.id" class="input w-full py-2 sm:w-36" [value]="choice(p)" (change)="choose(p, $any($event.target).value)">
                @if (p.sizes.length > 1) {
                  <option value="">{{ p.optionLabel }}…</option>
                }
                @for (s of p.sizes; track s.label) {
                  <option [value]="s.label" [disabled]="s.stock === 0">{{ s.label }}{{ s.stock === 0 ? ' — sold out' : s.stock <= 2 ? ' — ' + s.stock + ' left' : '' }}</option>
                }
              </select>
              <button type="button" (click)="addToBag(p)" class="btn-primary shrink-0 px-4 py-2 text-xs"><app-icon name="bag" class="size-4" /> Add</button>
            } @else {
              <a [routerLink]="['/shop', p.department, p.category]" class="btn-outline px-4 py-2 text-xs">Find similar</a>
            }
            <button type="button" (click)="remove(p)" class="rounded-full p-2 text-neutral-500 hover:bg-neutral-100 hover:text-red-700" [attr.aria-label]="'Remove ' + p.title"><app-icon name="trash" class="size-4" /></button>
          </div>
        </li>
      } @empty {
        <li class="flex flex-col items-center px-6 py-14 text-center">
          <app-icon name="heart" class="size-10 text-neutral-300" />
          <p class="mt-3 font-semibold">Your wishlist is empty</p>
          <p class="mt-1 text-sm text-neutral-600">Tap the heart on any item to save it for later.</p>
          <a routerLink="/collections/trending" class="btn-primary mt-5">Discover trending</a>
        </li>
      }
    </ul>
  `,
})
export class AccountWishlist {
  protected readonly wishlist = inject(WishlistService);
  protected readonly products = inject(ProductService);
  private readonly cart = inject(CartService);
  private readonly ui = inject(UiService);
  private readonly choices = signal<Record<string, string>>({});

  protected choice(p: Product): string {
    const inStock = p.sizes.filter((s) => s.stock > 0);
    return this.choices()[p.id] ?? (p.sizes.length === 1 && inStock.length ? inStock[0].label : '');
  }

  protected choose(p: Product, value: string): void {
    this.choices.update((c) => ({ ...c, [p.id]: value }));
  }

  protected async addToBag(p: Product): Promise<void> {
    const size = this.choice(p);
    if (!size) {
      this.ui.toast(`Choose a ${p.optionLabel.toLowerCase()} first`, { tone: 'error' });
      return;
    }
    const result = await this.cart.add(p, size, p.colors[0].name);
    if (!result.ok) {
      this.ui.toast(result.reason, { tone: 'error' });
      return;
    }
    this.ui.toast(`Added to bag · ${size}`, { image: p.images[0].thumb, action: { label: 'View bag', link: '/account/cart' } });
  }

  protected remove(p: Product): void {
    this.wishlist.remove(p.id);
    this.ui.toast('Removed from your wishlist', { tone: 'info' });
  }
}
