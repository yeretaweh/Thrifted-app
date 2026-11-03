import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Avatar } from '../../components/avatar/avatar';
import { Icon, IconName } from '../../components/icon/icon';
import { AuthService } from '../../services/auth.service';
import { MessagesService } from '../../services/messages.service';
import { NotificationsService } from '../../services/notifications.service';
import { OrdersService } from '../../services/orders.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';

@Component({
  selector: 'app-seller-hub-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shop(); as s) {
      <div class="border-b border-neutral-200 bg-paper">
        <div class="container-page flex flex-wrap items-center justify-between gap-4 py-5">
          <div class="flex items-center gap-3">
            <app-avatar [src]="s.avatar" [name]="s.name" class="size-12" />
            <div>
              <p class="eyebrow">Seller Hub</p>
              <p class="text-lg font-semibold">{{ s.name }}</p>
            </div>
          </div>
          <div class="flex gap-2">
            <a [routerLink]="['/sellers', s.id]" class="btn-outline px-4 py-2 text-xs">View public shop</a>
            <a routerLink="/seller-hub/listings/new" class="btn-primary px-4 py-2 text-xs"><app-icon name="plus" class="size-4" /> New listing</a>
          </div>
        </div>
      </div>
      <div class="container-page grid gap-8 py-8 lg:grid-cols-[240px_1fr]">
        <nav class="scrollbar-none -mx-4 flex gap-1 overflow-x-auto px-4 lg:sticky lg:top-36 lg:mx-0 lg:flex-col lg:self-start lg:px-0" aria-label="Seller Hub">
          @for (item of nav; track item.link) {
            <a [routerLink]="item.link" routerLinkActive="bg-ink! text-white! hover:bg-ink!" [routerLinkActiveOptions]="{ exact: !!item.exact }" class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap text-neutral-700 transition hover:bg-neutral-100">
              <app-icon [name]="item.icon" class="size-5" />
              <span class="flex-1">{{ item.label }}</span>
              @if (item.badge && item.badge()) {
                <span class="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">{{ item.badge() }}</span>
              }
            </a>
          }
          <button type="button" (click)="logout()" class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100 lg:mt-2 lg:border-t lg:border-neutral-200 lg:pt-4">
            <app-icon name="logout" class="size-5" /> Sign out
          </button>
        </nav>
        <main class="min-w-0"><router-outlet /></main>
      </div>
    }
  `,
})
export class SellerHubShell {
  private readonly auth = inject(AuthService);
  private readonly sellers = inject(SellersService);
  private readonly orders = inject(OrdersService);
  private readonly messages = inject(MessagesService);
  private readonly notifications = inject(NotificationsService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly shop = computed(() => this.sellers.byId(this.auth.user()?.sellerId));
  private readonly toDispatch = computed(() => {
    const id = this.auth.user()?.sellerId;
    return this.orders.forMyShop().filter((o) => !o.cancelledAt && o.shipments.some((s) => s.sellerId === id && s.status === 'processing')).length;
  });

  protected readonly nav: { label: string; link: string; icon: IconName; exact?: boolean; badge?: () => number }[] = [
    { label: 'Overview', link: '/seller-hub', icon: 'chart', exact: true },
    { label: 'Orders', link: '/seller-hub/orders', icon: 'package', badge: () => this.toDispatch() },
    { label: 'Listings', link: '/seller-hub/listings', icon: 'tag' },
    { label: 'Messages', link: '/seller-hub/messages', icon: 'chat', badge: () => this.messages.unread() },
    { label: 'Notifications', link: '/seller-hub/notifications', icon: 'bell', badge: () => this.notifications.unread() },
    { label: 'Shop profile', link: '/seller-hub/shop', icon: 'store' },
    { label: 'Account', link: '/seller-hub/account', icon: 'user' },
    { label: 'Settings', link: '/seller-hub/settings', icon: 'cog' },
  ];

  protected logout(): void {
    this.auth.logout();
    this.ui.toast('You have been signed out', { tone: 'info' });
    this.router.navigateByUrl('/');
  }
}
