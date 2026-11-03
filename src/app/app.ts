import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationStart, Router, RouterOutlet } from '@angular/router';
import { Footer } from './components/footer/footer';
import { Header } from './components/header/header';
import { QuickView } from './components/quick-view/quick-view';
import { SizeGuide } from './components/size-guide/size-guide';
import { Toasts } from './components/toasts/toasts';
import { UiService } from './services/ui.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, Header, Footer, QuickView, SizeGuide, Toasts],
  templateUrl: './app.html',
})
export class App {
  private readonly router = inject(Router);
  private readonly ui = inject(UiService);
  /** True while a lazily-loaded page chunk is being fetched. */
  protected readonly navigating = signal(false);
  protected readonly navError = signal(false);
  private lastPath = '';

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe((e) => {
      if (e instanceof NavigationStart) {
        this.navigating.set(true);
        this.navError.set(false);
      } else if (e instanceof NavigationEnd) {
        this.navigating.set(false);
        this.ui.closeQuickView();
        this.ui.closeSizeGuide();
        // Scroll to top on page changes, but not when only filters/sort (query params) change.
        const path = e.urlAfterRedirects.split(/[?#]/)[0];
        if (path !== this.lastPath) window.scrollTo({ top: 0 });
        this.lastPath = path;
      } else if (e instanceof NavigationCancel) {
        this.navigating.set(false);
      } else if (e instanceof NavigationError) {
        this.navigating.set(false);
        this.navError.set(true);
      }
    });
  }

  protected reload(): void {
    location.reload();
  }
}
