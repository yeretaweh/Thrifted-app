import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-rating-stars',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex items-center gap-1.5' },
  template: `
    <span class="relative inline-flex" role="img" [attr.aria-label]="rating() + ' out of 5 stars'">
      <span class="flex text-neutral-200">
        @for (i of stars; track i) {
          <app-icon name="star" [class]="sizeClass()" />
        }
      </span>
      <span class="absolute inset-0 flex overflow-hidden text-amber-400" [style.width.%]="percent()">
        @for (i of stars; track i) {
          <app-icon name="star" [class]="sizeClass()" />
        }
      </span>
    </span>
    @if (count() !== null) {
      <span class="text-xs text-neutral-500">
        @if (showValue()) {
          <span class="font-medium text-neutral-800">{{ rating().toFixed(1) }}</span>
        }
        ({{ count() }})
      </span>
    }
  `,
})
export class RatingStars {
  readonly rating = input(0);
  readonly count = input<number | null>(null);
  readonly showValue = input(false);
  readonly size = input<'sm' | 'md' | 'lg'>('sm');
  protected readonly stars = [1, 2, 3, 4, 5];
  protected readonly percent = computed(() => (this.rating() / 5) * 100);
  protected readonly sizeClass = computed(
    () => ({ sm: 'size-3.5 shrink-0', md: 'size-4.5 shrink-0', lg: 'size-6 shrink-0' })[this.size()],
  );
}
