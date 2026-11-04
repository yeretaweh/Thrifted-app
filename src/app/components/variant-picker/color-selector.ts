import { ChangeDetectionStrategy, Component, input, model } from '@angular/core';
import { ProductColor } from '../../models/product';

@Component({
  selector: 'app-color-selector',
  host: { class: 'block' },
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="mb-2.5 text-sm font-semibold">
      Colour <span class="ml-1 font-normal text-neutral-600">{{ selected() }}</span>
    </p>
    @if (colors().length > 1) {
      <div role="radiogroup" aria-label="Colour" class="flex flex-wrap gap-2.5">
        @for (c of colors(); track c.name) {
          <button
            type="button"
            role="radio"
            [attr.aria-checked]="selected() === c.name"
            [attr.aria-label]="c.name"
            [attr.title]="c.name"
            (click)="selected.set(c.name)"
            class="size-9 rounded-full p-0.5 ring-offset-2 transition"
            [class]="selected() === c.name ? 'ring-2 ring-ink' : 'ring-1 ring-neutral-200 hover:ring-neutral-400'"
          >
            <span class="block size-full rounded-full border border-black/10" [style.background]="c.hex"></span>
          </button>
        }
      </div>
    }
  `,
})
export class ColorSelector {
  readonly colors = input.required<ProductColor[]>();
  readonly selected = model<string | null>(null);
}
