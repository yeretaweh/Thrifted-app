import { computed, DOCUMENT, effect, inject, Injectable, signal } from '@angular/core';
import { persistedSignal } from './storage';

export type ThemeMode = 'light' | 'dark' | 'system';

/**
 * Light / dark / system theme. The resolved theme is applied as a `dark` class
 * on <html>; index.html applies it before Angular boots so there's no flash.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly media = this.document.defaultView?.matchMedia('(prefers-color-scheme: dark)');

  readonly mode = persistedSignal<ThemeMode>('theme', 'system');
  private readonly systemDark = signal(this.media?.matches ?? false);
  readonly isDark = computed(() => (this.mode() === 'system' ? this.systemDark() : this.mode() === 'dark'));

  constructor() {
    this.media?.addEventListener('change', (e) => this.systemDark.set(e.matches));
    effect(() => this.apply(this.isDark()));
  }

  setMode(mode: ThemeMode): void {
    if (mode === this.mode()) return;
    const willBeDark = mode === 'system' ? this.systemDark() : mode === 'dark';
    const doc = this.document as Document & { startViewTransition?: (cb: () => void) => unknown };
    const reduceMotion = this.document.defaultView?.matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Cross-fade the whole page when the browser supports view transitions; otherwise animate colours.
    if (willBeDark !== this.isDark() && doc.startViewTransition && !reduceMotion) {
      doc.startViewTransition(() => {
        this.mode.set(mode);
        this.apply(willBeDark);
      });
      return;
    }
    const root = this.document.documentElement;
    root.classList.add('theme-transition');
    this.mode.set(mode);
    setTimeout(() => root.classList.remove('theme-transition'), 400);
  }

  private apply(dark: boolean): void {
    const root = this.document.documentElement;
    root.classList.toggle('dark', dark);
    root.style.colorScheme = dark ? 'dark' : 'light';
    this.document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#141414' : '#111111');
  }
}
