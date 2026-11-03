import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** Profile picture with an initials fallback. Size it with classes on the host (e.g. `size-10`). */
@Component({
  selector: 'app-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-100 font-semibold text-brand-700 select-none' },
  template: `
    @if (src()) {
      <img [src]="src()" [alt]="name()" class="no-dim size-full object-cover" />
    } @else {
      <span class="text-[0.8em] leading-none" aria-hidden="true">{{ initials() }}</span>
      <span class="sr-only">{{ name() }}</span>
    }
  `,
})
export class Avatar {
  readonly src = input<string | null | undefined>();
  readonly name = input('');
  protected readonly initials = computed(
    () =>
      this.name()
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join('') || '?',
  );
}
