import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Icon, IconName } from '../../components/icon/icon';
import { AuthService } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';

/** Marketplace administration. Every action here is re-checked by the API (admin role) and audit-logged. */
@Component({
  selector: 'app-admin-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="border-b border-neutral-200 bg-paper">
      <div class="container-page flex items-center justify-between gap-4 py-5">
        <div>
          <p class="eyebrow">Taweh admin</p>
          <p class="text-lg font-semibold">{{ auth.user()?.name }}</p>
        </div>
        <a routerLink="/" class="btn-outline px-4 py-2 text-xs">View storefront</a>
      </div>
    </div>
    <div class="container-page grid gap-8 py-8 lg:grid-cols-[220px_1fr]">
      <nav class="scrollbar-none -mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-36 lg:mx-0 lg:flex-col lg:self-start lg:px-0" aria-label="Admin">
        @for (item of nav; track item.link) {
          <a [routerLink]="item.link" routerLinkActive="bg-ink! text-white! hover:bg-ink!" [routerLinkActiveOptions]="{ exact: !!item.exact }" class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap text-neutral-700 transition hover:bg-neutral-100">
            <app-icon [name]="item.icon" class="size-5" /> {{ item.label }}
          </a>
        }
        <button type="button" (click)="logout()" class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100 lg:mt-2 lg:border-t lg:border-neutral-200 lg:pt-4">
          <app-icon name="logout" class="size-5" /> Sign out
        </button>
      </nav>
      <main class="min-w-0"><router-outlet /></main>
    </div>
  `,
})
export class AdminShell {
  protected readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly nav: { label: string; link: string; icon: IconName; exact?: boolean }[] = [
    { label: 'Overview', link: '/admin', icon: 'chart', exact: true },
    { label: 'Users & shops', link: '/admin/users', icon: 'user' },
    { label: 'Listings', link: '/admin/listings', icon: 'tag' },
    { label: 'Orders', link: '/admin/orders', icon: 'package' },
    { label: 'Payments', link: '/admin/payments', icon: 'lock' },
    { label: 'Reports', link: '/admin/reports', icon: 'shield' },
    { label: 'Promotions', link: '/admin/promotions', icon: 'sparkles' },
  ];

  protected async logout(): Promise<void> {
    await this.auth.logout();
    this.ui.toast('You have been signed out', { tone: 'info' });
    this.router.navigateByUrl('/');
  }
}
