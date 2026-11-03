import { ChangeDetectionStrategy, Component, computed, effect, inject, linkedSignal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SellersService } from '../../services/sellers.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';
import { RecentlyViewedService } from '../../services/recently-viewed.service';
import { UiService } from '../../services/ui.service';
import { ConditionBadge } from '../condition-badge/condition-badge';
import { Icon } from '../icon/icon';
import { Modal } from '../modal/modal';
import { RatingStars } from '../rating-stars/rating-stars';
import { SmartImg } from '../smart-img/smart-img';
import { AddToBag } from '../variant-picker/add-to-bag';

@Component({
  selector: 'app-quick-view',
  imports: [Modal, SmartImg, RouterLink, MoneyPipe, ConditionBadge, RatingStars, AddToBag, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (product(); as p) {
      <app-modal [label]="'Quick view: ' + p.title" widthClass="sm:max-w-4xl" (close)="ui.closeQuickView()">
        <div class="grid sm:grid-cols-2">
          <div class="bg-neutral-50 p-3 sm:p-4">
            <app-smart-img [src]="p.images[imageIndex()].url" [alt]="p.images[imageIndex()].alt" [eager]="true" class="aspect-[4/5] rounded-xl" />
            <div class="mt-3 flex gap-2">
              @for (img of p.images; track img.thumb; let i = $index) {
                <button type="button" (click)="imageIndex.set(i)" class="w-16 overflow-hidden rounded-lg ring-offset-2 transition" [class]="i === imageIndex() ? 'ring-2 ring-ink' : 'opacity-70 hover:opacity-100'" [attr.aria-label]="'Show image ' + (i + 1)">
                  <app-smart-img [src]="img.thumb" alt="" class="aspect-[4/5]" />
                </button>
              }
            </div>
          </div>
          <div class="flex flex-col p-6 sm:p-8">
            <p class="eyebrow">{{ p.brand }}</p>
            <h2 class="mt-1 pr-8 text-xl font-semibold">{{ p.title }}</h2>
            <div class="mt-2 flex flex-wrap items-center gap-3">
              <app-condition-badge [condition]="p.condition" size="md" />
              @if (p.reviewCount) {
                <app-rating-stars [rating]="p.rating" [count]="p.reviewCount" [showValue]="true" />
              }
            </div>
            <div class="mt-4 flex items-baseline gap-2">
              <span class="text-2xl font-bold" [class.text-sale]="p.originalPrice">{{ p.price | money }}</span>
              @if (p.originalPrice) {
                <span class="text-neutral-400 line-through">{{ p.originalPrice | money }}</span>
                <span class="rounded bg-red-50 px-1.5 py-0.5 text-xs font-bold text-sale">-{{ discount() }}%</span>
              }
            </div>
            <p class="mt-3 line-clamp-3 text-sm text-neutral-600">{{ p.description }}</p>
            <app-add-to-bag [product]="p" class="mt-6" />
            @if (seller(); as s) {
              <p class="mt-5 flex items-center gap-1.5 text-xs text-neutral-500">
                <app-icon name="store" class="size-4" /> Sold by
                <a [routerLink]="['/sellers', s.id]" (click)="ui.closeQuickView()" class="font-medium text-ink hover:underline">{{ s.name }}</a>
                · {{ s.location }}
              </p>
            }
            <a [routerLink]="['/products', p.id]" (click)="ui.closeQuickView()" class="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-semibold underline underline-offset-4">
              View full details <app-icon name="arrow-right" class="size-4" />
            </a>
          </div>
        </div>
      </app-modal>
    }
  `,
})
export class QuickView {
  protected readonly ui = inject(UiService);
  private readonly productsSvc = inject(ProductService);
  private readonly recent = inject(RecentlyViewedService);
  private readonly sellersSvc = inject(SellersService);

  protected readonly product = computed(() => {
    const id = this.ui.quickViewId();
    return id ? this.productsSvc.findById(id) : null;
  });
  protected readonly imageIndex = linkedSignal({ source: this.ui.quickViewId, computation: () => 0 });
  protected readonly seller = computed(() => {
    const p = this.product();
    return p ? this.sellersSvc.byId(p.sellerId) : undefined;
  });
  protected readonly discount = computed(() => {
    const p = this.product();
    return p ? this.productsSvc.discountPercent(p) : 0;
  });

  constructor() {
    // Previewing counts as browsing activity for recommendations.
    effect(() => {
      const id = this.ui.quickViewId();
      if (id) untracked(() => this.recent.track(id));
    });
  }
}
