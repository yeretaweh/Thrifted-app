import { ChangeDetectionStrategy, Component, input, linkedSignal } from '@angular/core';
import { IMAGE_FALLBACK } from '../../data/images';

/** Image with a shimmer placeholder while loading and a local fallback if the CDN fails. */
@Component({
  selector: 'app-smart-img',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // No positioning on the host so callers can make it absolute/relative as needed.
  host: { class: 'block overflow-hidden bg-neutral-100', '[class.skeleton]': '!loaded()' },
  template: `
    <img
      [src]="current()"
      [alt]="alt()"
      [attr.loading]="eager() ? 'eager' : 'lazy'"
      [attr.fetchpriority]="eager() ? 'high' : null"
      decoding="async"
      (load)="loaded.set(true)"
      (error)="onError()"
      class="size-full object-cover transition-opacity duration-500"
      [class]="imgClass()"
      [class.opacity-0]="!loaded()"
    />
  `,
})
export class SmartImg {
  readonly src = input.required<string>();
  readonly alt = input('');
  readonly eager = input(false);
  readonly imgClass = input('');

  protected readonly current = linkedSignal(() => this.src());
  protected readonly loaded = linkedSignal({ source: this.src, computation: () => false });

  protected onError(): void {
    if (this.current() !== IMAGE_FALLBACK) this.current.set(IMAGE_FALLBACK);
    else this.loaded.set(true);
  }
}
