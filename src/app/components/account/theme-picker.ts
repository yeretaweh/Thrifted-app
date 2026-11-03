import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { ThemeMode, ThemeService } from '../../services/theme.service';
import { Icon, IconName } from '../icon/icon';

export const THEME_OPTIONS: { mode: ThemeMode; label: string; icon: IconName; hint: string }[] = [
  { mode: 'light', label: 'Light', icon: 'sun', hint: 'Bright and clean' },
  { mode: 'dark', label: 'Dark', icon: 'moon', hint: 'Easy on the eyes at night' },
  { mode: 'system', label: 'System', icon: 'monitor', hint: 'Match your device setting' },
];

@Component({
  selector: 'app-theme-picker',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="radiogroup" aria-label="Theme" class="grid gap-2" [class]="compact() ? 'grid-cols-3' : 'sm:grid-cols-3'">
      @for (o of options; track o.mode) {
        <button
          type="button"
          role="radio"
          [attr.aria-checked]="theme.mode() === o.mode"
          (click)="theme.setMode(o.mode)"
          class="flex items-center gap-3 rounded-xl border text-left transition"
          [class]="(theme.mode() === o.mode ? 'border-ink bg-neutral-50 ring-1 ring-ink' : 'border-neutral-200 hover:border-neutral-400') + (compact() ? ' flex-col justify-center gap-1.5 p-3 text-center text-xs font-medium' : ' p-4')"
        >
          <app-icon [name]="o.icon" [class]="compact() ? 'size-5' : 'size-6'" />
          @if (compact()) {
            {{ o.label }}
          } @else {
            <span><span class="block text-sm font-semibold">{{ o.label }}</span><span class="text-xs text-neutral-500">{{ o.hint }}</span></span>
          }
        </button>
      }
    </div>
  `,
})
export class ThemePicker {
  readonly compact = input(false);
  protected readonly theme = inject(ThemeService);
  protected readonly options = THEME_OPTIONS;
}
