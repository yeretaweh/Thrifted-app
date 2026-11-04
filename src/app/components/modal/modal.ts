import { ChangeDetectionStrategy, Component, DOCUMENT, ElementRef, effect, inject, input, output, viewChild } from '@angular/core';
import { Icon } from '../icon/icon';

/** Accessible dialog shell: backdrop, Escape to close, scroll lock and focus handling. */
@Component({
  selector: 'app-modal',
  imports: [Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown.escape)': 'onEscape()' },
  template: `
    <div class="fixed inset-0 z-[60] flex items-end justify-center sm:items-center sm:p-6">
      <div class="animate-fade-in absolute inset-0 bg-black/50 backdrop-blur-[2px]" (click)="close.emit()"></div>
      <div
        #panel
        role="dialog"
        aria-modal="true"
        [attr.aria-label]="label()"
        tabindex="-1"
        class="animate-slide-up relative max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white shadow-2xl outline-none sm:rounded-2xl"
        [class]="widthClass()"
      >
        <button type="button" (click)="close.emit()" class="absolute top-3 right-3 z-10 flex size-10 items-center justify-center rounded-full bg-white/90 transition hover:bg-neutral-100" aria-label="Close">
          <app-icon name="x" class="size-5" />
        </button>
        <ng-content />
      </div>
    </div>
  `,
})
export class Modal {
  readonly label = input('Dialog');
  readonly widthClass = input('sm:max-w-lg');
  readonly close = output<void>();

  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');
  private readonly document = inject(DOCUMENT);

  /** With stacked dialogs (size guide over quick view), Escape closes only the top one. */
  protected onEscape(): void {
    const dialogs = this.document.querySelectorAll('[role="dialog"]');
    if (dialogs[dialogs.length - 1] === this.panel().nativeElement) this.close.emit();
  }

  constructor() {
    effect((onCleanup) => {
      const previouslyFocused = this.document.activeElement as HTMLElement | null;
      const body = this.document.body;
      const overflow = body.style.overflow;
      body.style.overflow = 'hidden';
      this.panel().nativeElement.focus();
      onCleanup(() => {
        body.style.overflow = overflow;
        previouslyFocused?.focus?.();
      });
    });
  }
}
