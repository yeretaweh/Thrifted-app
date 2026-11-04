import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-pagination',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (totalPages() > 1) {
      <nav class="flex items-center justify-center gap-1.5" aria-label="Pagination">
        <button type="button" (click)="pageChange.emit(page() - 1)" [disabled]="page() <= 1" class="flex h-10 items-center gap-1 rounded-full border border-neutral-300 px-4 text-sm font-medium transition hover:border-ink disabled:pointer-events-none disabled:opacity-40">
          <app-icon name="chevron-left" class="size-4" /> <span class="max-sm:hidden">Previous</span>
        </button>
        @for (p of pages(); track $index) {
          @if (p === null) {
            <span class="px-1 text-neutral-400">…</span>
          } @else {
            <button type="button" (click)="pageChange.emit(p)" class="size-10 rounded-full text-sm font-medium transition" [class]="p === page() ? 'bg-ink text-white' : 'hover:bg-neutral-100'" [attr.aria-current]="p === page() ? 'page' : null">{{ p }}</button>
          }
        }
        <button type="button" (click)="pageChange.emit(page() + 1)" [disabled]="page() >= totalPages()" class="flex h-10 items-center gap-1 rounded-full border border-neutral-300 px-4 text-sm font-medium transition hover:border-ink disabled:pointer-events-none disabled:opacity-40">
          <span class="max-sm:hidden">Next</span> <app-icon name="chevron-right" class="size-4" />
        </button>
      </nav>
    }
  `,
})
export class Pagination {
  readonly page = input.required<number>();
  readonly totalPages = input.required<number>();
  readonly pageChange = output<number>();

  /** Page numbers with `null` gaps, e.g. 1 … 4 5 6 … 10. */
  protected readonly pages = computed<(number | null)[]>(() => {
    const total = this.totalPages();
    const current = this.page();
    const out: (number | null)[] = [];
    for (let p = 1; p <= total; p++) {
      if (p === 1 || p === total || Math.abs(p - current) <= 1) out.push(p);
      else if (out[out.length - 1] !== null) out.push(null);
    }
    return out;
  });
}
