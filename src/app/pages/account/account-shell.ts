import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Avatar } from '../../components/avatar/avatar';
import { Icon, IconName } from '../../components/icon/icon';
import { AuthService } from '../../services/auth.service';
import { CartService } from '../../services/cart.service';
import { MessagesService } from '../../services/messages.service';
import { NotificationsService } from '../../services/notifications.service';
import { orderStatus, OrdersService } from '../../services/orders.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';

interface NavItem {
  label: string;
  link: string;
  icon: IconName;
  badge?: () => number;
  exact?: boolean;
}

/** Layout for the buyer portal: sidebar navigation + the active section. */
@Component({
  selector: 'app-account-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.user(); as u) {
      <div class="container-page grid gap-8 py-8 lg:grid-cols-[264px_1fr] lg:py-10">
        <aside class="lg:sticky lg:top-36 lg:self-start">
          <div class="flex items-center gap-3 rounded-2xl bg-paper p-4">
            <app-avatar [src]="u.avatar" [name]="u.name" class="size-12 text-base" />
            <div class="min-w-0">
              <p class="truncate font-semibold">{{ u.name }}</p>
              <p class="truncate text-xs text-neutral-500">{{ u.email }}</p>
            </div>
          </div>
          <nav class="scrollbar-none -mx-4 mt-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0" aria-label="My account">
            @for (item of nav; track item.link) {
              <a
                [routerLink]="item.link"
                routerLinkActive="bg-ink! text-white! hover:bg-ink!"
                [routerLinkActiveOptions]="{ exact: !!item.exact }"
                class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium whitespace-nowrap text-neutral-700 transition hover:bg-neutral-100"
              >
                <app-icon [name]="item.icon" class="size-5" />
                <span class="flex-1">{{ item.label }}</span>
                @if (item.badge && item.badge()) {
                  <span class="rounded-full bg-brand-500 px-1.5 py-0.5 text-[10px] leading-none font-bold text-white">{{ item.badge() }}</span>
                }
              </a>
            }
            <button type="button" (click)="logout()" class="flex shrink-0 items-center gap-3 rounded-xl px-4 py-2.5 text-sm font-medium text-neutral-700 transition hover:bg-neutral-100 lg:mt-2 lg:border-t lg:border-neutral-200 lg:pt-4">
              <app-icon name="logout" class="size-5" /> Sign out
            </button>
          </nav>
        </aside>
        <main class="min-w-0">
          <router-outlet />
        </main>
      </div>
    }
  `,
})
export class AccountShell {
  protected readonly auth = inject(AuthService);
  private readonly cart = inject(CartService);
  private readonly wishlist = inject(WishlistService);
  private readonly messages = inject(MessagesService);
  private readonly notifications = inject(NotificationsService);
  private readonly orders = inject(OrdersService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  private readonly activeOrders = computed(() => this.orders.mine().filter((o) => !['delivered', 'cancelled'].includes(orderStatus(o))).length);

  protected readonly nav: NavItem[] = [
    { label: 'Overview', link: '/account', icon: 'home', exact: true },
    { label: 'My account', link: '/account/profile', icon: 'user' },
    { label: 'My orders', link: '/account/orders', icon: 'package', badge: () => this.activeOrders() },
    { label: 'Wishlist', link: '/account/wishlist', icon: 'heart', badge: () => this.wishlist.count() },
    { label: 'Shopping bag', link: '/account/cart', icon: 'bag', badge: () => this.cart.count() },
    { label: 'Messages', link: '/account/messages', icon: 'chat', badge: () => this.messages.unread() },
    { label: 'Notifications', link: '/account/notifications', icon: 'bell', badge: () => this.notifications.unread() },
    { label: 'Settings', link: '/account/settings', icon: 'cog' },
  ];

  protected async logout(): Promise<void> {
    await this.auth.logout();
    this.ui.toast('You have been signed out', { tone: 'info' });
    this.router.navigateByUrl('/');
  }
}
