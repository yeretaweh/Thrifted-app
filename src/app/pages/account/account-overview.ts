import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Icon } from '../../components/icon/icon';
import { ProductRail } from '../../components/product-rail/product-rail';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { CartService } from '../../services/cart.service';
import { MessagesService } from '../../services/messages.service';
import { NotificationsService } from '../../services/notifications.service';
import { orderStatus, OrdersService } from '../../services/orders.service';
import { RecommendationService } from '../../services/recommendation.service';
import { WishlistService } from '../../services/wishlist.service';

@Component({
  selector: 'app-account-overview',
  imports: [RouterLink, DatePipe, MoneyPipe, Icon, StatusBadge, ProductRail],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.user(); as u) {
      <h1 class="heading-display text-4xl sm:text-5xl">{{ greeting() }}, {{ u.name.split(' ')[0] }}</h1>
      <p class="mt-1 text-neutral-600">Here's what's happening with your orders and saved items.</p>

      <div class="mt-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        @for (s of stats(); track s.label) {
          <a [routerLink]="s.link" class="group rounded-2xl border border-neutral-200 p-5 transition hover:border-ink">
            <app-icon [name]="s.icon" class="size-6 text-brand-600" />
            <p class="mt-3 text-3xl font-bold">{{ s.value }}</p>
            <p class="text-sm text-neutral-600 group-hover:text-ink">{{ s.label }}</p>
          </a>
        }
      </div>

      <div class="mt-10 grid gap-8 xl:grid-cols-[1fr_340px]">
        <section>
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-semibold">Recent orders</h2>
            <a routerLink="/account/orders" class="text-sm font-semibold underline underline-offset-4">View all</a>
          </div>
          <ul class="mt-4 space-y-3">
            @for (o of recentOrders(); track o.id) {
              <li>
                <a [routerLink]="['/account/orders', o.id]" class="flex items-center gap-4 rounded-2xl border border-neutral-200 p-4 transition hover:border-ink">
                  <div class="flex -space-x-3">
                    @for (l of o.lines.slice(0, 3); track $index) {
                      <img [src]="l.image" alt="" class="h-14 w-11 rounded-lg border-2 border-white object-cover" />
                    }
                  </div>
                  <div class="min-w-0 flex-1">
                    <p class="font-semibold">{{ o.id }}</p>
                    <p class="text-xs text-neutral-500">{{ o.createdAt | date: 'd MMM y' }} · {{ o.total | money }}</p>
                  </div>
                  <app-status-badge [status]="status(o)" />
                </a>
              </li>
            } @empty {
              <li class="rounded-2xl bg-paper p-8 text-center text-sm text-neutral-600">
                No orders yet. <a routerLink="/collections/new-arrivals" class="font-semibold underline">Find something you love</a>.
              </li>
            }
          </ul>
        </section>

        <section>
          <div class="flex items-center justify-between">
            <h2 class="text-lg font-semibold">Notifications</h2>
            <a routerLink="/account/notifications" class="text-sm font-semibold underline underline-offset-4">All</a>
          </div>
          <ul class="mt-4 space-y-2">
            @for (n of notifications.mine().slice(0, 5); track n.id) {
              <li>
                <a [routerLink]="n.link" (click)="notifications.markRead(n.id)" class="block rounded-xl p-3 text-sm transition hover:bg-neutral-50" [class.bg-brand-50]="!n.read">
                  <p class="font-medium">{{ n.title }}</p>
                  <p class="line-clamp-2 text-xs text-neutral-600">{{ n.body }}</p>
                  <p class="mt-1 text-[11px] text-neutral-400">{{ n.at | date: 'd MMM, HH:mm' }}</p>
                </a>
              </li>
            } @empty {
              <li class="rounded-xl bg-paper p-5 text-sm text-neutral-600">You're all caught up.</li>
            }
          </ul>
        </section>
      </div>

      <app-product-rail class="mt-14" title="Picked for you" [eyebrow]="reco().personalised ? 'Based on your activity' : 'Popular now'" [products]="reco().items" />
    }
  `,
})
export class AccountOverview {
  protected readonly auth = inject(AuthService);
  protected readonly notifications = inject(NotificationsService);
  private readonly orders = inject(OrdersService);
  private readonly cart = inject(CartService);
  private readonly wishlist = inject(WishlistService);
  private readonly messages = inject(MessagesService);
  private readonly recommendations = inject(RecommendationService);

  protected readonly recentOrders = computed(() => this.orders.mine().slice(0, 4));
  protected readonly reco = computed(() => this.recommendations.recommend(12));
  protected readonly status = orderStatus;
  protected readonly greeting = computed(() => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  });
  protected readonly stats = computed(() => [
    { label: 'Active orders', value: this.orders.mine().filter((o) => !['delivered', 'cancelled'].includes(orderStatus(o))).length, icon: 'truck' as const, link: '/account/orders' },
    { label: 'Unread messages', value: this.messages.unread(), icon: 'chat' as const, link: '/account/messages' },
    { label: 'Saved items', value: this.wishlist.count(), icon: 'heart' as const, link: '/account/wishlist' },
    { label: 'In your bag', value: this.cart.count(), icon: 'bag' as const, link: '/account/cart' },
  ]);
}
