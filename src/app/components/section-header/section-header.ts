import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-section-header',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'mb-6 flex items-end justify-between gap-4' },
  template: `
    <div>
      @if (eyebrow()) {
        <p class="eyebrow mb-1.5">{{ eyebrow() }}</p>
      }
      <h2 class="heading-display text-3xl sm:text-4xl">{{ title() }}</h2>
      @if (subtitle()) {
        <p class="mt-1.5 max-w-xl text-sm text-neutral-600">{{ subtitle() }}</p>
      }
    </div>
    <div class="flex shrink-0 items-center gap-3">
      <ng-content />
      @if (link()) {
        <a
          [routerLink]="link()"
          [queryParams]="linkParams()"
          class="group inline-flex items-center gap-1.5 text-sm font-semibold whitespace-nowrap underline-offset-4 hover:underline"
        >
          {{ linkLabel() }}
          <app-icon name="arrow-right" class="size-4 transition group-hover:translate-x-0.5" />
        </a>
      }
    </div>
  `,
})
export class SectionHeader {
  readonly title = input.required<string>();
  readonly eyebrow = input<string>();
  readonly subtitle = input<string>();
  readonly link = input<string | unknown[]>();
  readonly linkParams = input<Record<string, string> | null>(null);
  readonly linkLabel = input('Shop all');
}
