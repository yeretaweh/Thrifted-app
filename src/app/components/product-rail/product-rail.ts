import { ChangeDetectionStrategy, Component, ElementRef, input, viewChild } from '@angular/core';
import { Product } from '../../models/product';
import { Icon } from '../icon/icon';
import { ProductCard } from '../product-card/product-card';
import { SectionHeader } from '../section-header/section-header';

/** Horizontally scrolling row of product cards with a section header. */
@Component({
  selector: 'app-product-rail',
  imports: [ProductCard, SectionHeader, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <app-section-header [title]="title()" [eyebrow]="eyebrow()" [subtitle]="subtitle()" [link]="link()" [linkParams]="linkParams()" [linkLabel]="linkLabel()">
      <ng-content select="[railActions]" />
      <div class="hidden gap-2 md:flex">
        <button type="button" (click)="scroll(-1)" class="flex size-10 items-center justify-center rounded-full border border-neutral-300 transition hover:border-ink" aria-label="Scroll left">
          <app-icon name="chevron-left" class="size-4" />
        </button>
        <button type="button" (click)="scroll(1)" class="flex size-10 items-center justify-center rounded-full border border-neutral-300 transition hover:border-ink" aria-label="Scroll right">
          <app-icon name="chevron-right" class="size-4" />
        </button>
      </div>
    </app-section-header>
    <div #track class="scrollbar-none -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6 lg:mx-0 lg:scroll-px-0 lg:px-0">
      @for (p of products(); track p.id) {
        <app-product-card [product]="p" class="w-[46%] shrink-0 snap-start sm:w-[31%] lg:w-[calc((100%-4rem)/5)]" />
      }
    </div>
  `,
})
export class ProductRail {
  readonly title = input.required<string>();
  readonly products = input.required<Product[]>();
  readonly eyebrow = input<string>();
  readonly subtitle = input<string>();
  readonly link = input<string | unknown[]>();
  readonly linkParams = input<Record<string, string> | null>(null);
  readonly linkLabel = input('Shop all');

  private readonly track = viewChild.required<ElementRef<HTMLElement>>('track');

  protected scroll(direction: 1 | -1): void {
    const el = this.track().nativeElement;
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' });
  }
}
