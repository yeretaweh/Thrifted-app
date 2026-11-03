import { ChangeDetectionStrategy, Component, computed, inject, input, model } from '@angular/core';
import { Product } from '../../models/product';
import { SIZE_RANGES } from '../../data/taxonomy';
import { CartService } from '../../services/cart.service';
import { UiService } from '../../services/ui.service';
import { Icon } from '../icon/icon';

interface SizeOption {
  label: string;
  stock: number;
  offered: boolean;
  /** Units the shopper can still add (stock minus what's already in their bag). */
  addable: number;
}

/**
 * Shows the product's full size range so shoppers can see at a glance which
 * sizes exist; sizes that are sold out or not offered are disabled.
 */
@Component({
  selector: 'app-size-selector',
  host: { class: 'block' },
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-2.5 flex items-center justify-between">
      <p class="text-sm font-semibold" [id]="labelId">
        {{ product().optionLabel }}
        @if (selected()) {
          <span class="ml-1 font-normal text-neutral-600">{{ selected() }}</span>
        }
      </p>
      @if (product().sizeSystem !== 'one-size' && product().sizeSystem !== 'variant') {
        <button type="button" (click)="ui.openSizeGuide(product().sizeSystem)" class="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-700 underline underline-offset-4 hover:text-ink">
          <app-icon name="ruler" class="size-4" /> Size guide
        </button>
      }
    </div>
    <div role="radiogroup" [attr.aria-labelledby]="labelId" class="grid gap-2" [class]="gridClass()">
      @for (o of options(); track o.label) {
        <button
          type="button"
          role="radio"
          [attr.aria-checked]="selected() === o.label"
          [disabled]="!o.offered || o.stock === 0"
          (click)="selected.set(o.label)"
          class="relative min-h-11 rounded-lg border px-2 py-2 text-sm font-medium transition disabled:cursor-not-allowed"
          [class]="
            selected() === o.label
              ? 'border-ink bg-ink text-white'
              : o.offered && o.stock > 0
                ? 'border-neutral-300 bg-white hover:border-ink'
                : 'border-neutral-200 bg-neutral-50 text-neutral-300'
          "
          [attr.title]="!o.offered ? 'Not available in ' + o.label : o.stock === 0 ? o.label + ' is sold out' : o.label"
        >
          {{ o.label }}
          @if (o.offered && o.stock === 0) {
            <span class="pointer-events-none absolute inset-0 overflow-hidden rounded-lg">
              <span class="absolute top-1/2 left-1/2 h-px w-[140%] -translate-x-1/2 -translate-y-1/2 -rotate-[20deg] bg-neutral-300"></span>
            </span>
          }
        </button>
      }
    </div>
    @if (error()) {
      <p class="mt-2 flex items-center gap-1.5 text-sm text-red-600" role="alert">
        <app-icon name="info" class="size-4" /> Please select a {{ product().optionLabel.toLowerCase() }}.
      </p>
    } @else if (selectedOption(); as o) {
      <p class="mt-2 text-xs" [class]="o.addable === 0 ? 'text-red-600' : o.stock <= 2 ? 'text-brand-600 font-medium' : 'text-emerald-700'">
        @if (o.addable === 0) {
          You already have all available units of {{ o.label }} in your bag.
        } @else if (o.stock === 1) {
          Only one available in {{ o.label }} — it's one of a kind.
        } @else if (o.stock <= 2) {
          Only {{ o.stock }} left in {{ o.label }}.
        } @else {
          In stock in {{ o.label }}.
        }
      </p>
    }
  `,
})
export class SizeSelector {
  readonly product = input.required<Product>();
  readonly selected = model<string | null>(null);
  readonly error = input(false);

  protected readonly ui = inject(UiService);
  private readonly cart = inject(CartService);
  protected readonly labelId = `size-label-${Math.random().toString(36).slice(2, 8)}`;

  protected readonly options = computed<SizeOption[]>(() => {
    const p = this.product();
    const offered = new Map(p.sizes.map((s) => [s.label, s.stock]));
    const range = p.sizeSystem === 'variant' ? p.sizes.map((s) => s.label) : SIZE_RANGES[p.sizeSystem];
    return range.map((label) => {
      const stock = offered.get(label) ?? 0;
      return { label, stock, offered: offered.has(label), addable: Math.max(0, stock - this.cart.qtyInCart(p.id, label)) };
    });
  });

  protected readonly selectedOption = computed(() => this.options().find((o) => o.label === this.selected()));

  protected readonly gridClass = computed(() => {
    const n = this.options().length;
    if (this.product().sizeSystem === 'variant') return n === 1 ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2 sm:grid-cols-3';
    return n === 1 ? 'grid-cols-2 sm:grid-cols-3' : n > 6 ? 'grid-cols-4' : 'grid-cols-3 sm:grid-cols-6';
  });
}
