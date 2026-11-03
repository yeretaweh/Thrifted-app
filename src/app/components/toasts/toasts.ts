import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiService } from '../../services/ui.service';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-toasts',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:items-end' },
  template: `
    @for (t of ui.toasts(); track t.id) {
      <div role="status" aria-live="polite" class="animate-slide-up pointer-events-auto flex w-full max-w-sm items-center gap-3 rounded-2xl bg-ink p-3 pr-4 text-sm text-white shadow-2xl">
        @if (t.image) {
          <img [src]="t.image" alt="" class="size-11 shrink-0 rounded-lg object-cover" />
        } @else {
          <span class="flex size-9 shrink-0 items-center justify-center rounded-full" [class]="t.tone === 'error' ? 'bg-red-500/20 text-red-300' : 'bg-white/10'">
            <app-icon [name]="t.tone === 'error' ? 'info' : 'check'" class="size-5" />
          </span>
        }
        <p class="flex-1 leading-snug">{{ t.message }}</p>
        @if (t.action) {
          <a [routerLink]="t.action.link" (click)="ui.dismiss(t.id)" class="shrink-0 font-semibold underline underline-offset-4">{{ t.action.label }}</a>
        }
        <button type="button" (click)="ui.dismiss(t.id)" class="shrink-0 text-white/60 hover:text-white" aria-label="Dismiss">
          <app-icon name="x" class="size-4" />
        </button>
      </div>
    }
  `,
})
export class Toasts {
  protected readonly ui = inject(UiService);
}
