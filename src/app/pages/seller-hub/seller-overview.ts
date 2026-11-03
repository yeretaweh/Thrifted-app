import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Icon } from '../../components/icon/icon';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { MessagesService } from '../../services/messages.service';
import { OrdersService } from '../../services/orders.service';
import { ProductService } from '../../services/product.service';

@Component({
  selector: 'app-seller-overview',
  imports: [RouterLink, DatePipe, MoneyPipe, Icon, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Shop overview</h1>
    <p class="mt-1 text-sm text-neutral-600">Sales and activity from orders placed on Taweh.</p>
    <div class="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      @for (s of stats(); track s.label) {
        <a [routerLink]="s.link" class="rounded-2xl border border-neutral-200 p-5 transition hover:border-ink">
          <app-icon [name]="s.icon" class="size-6 text-brand-600" />
          <p class="mt-3 text-2xl font-bold">{{ s.value }}</p>
          <p class="text-sm text-neutral-600">{{ s.label }}</p>
        </a>
      }
    </div>

    <div class="mt-10 grid gap-8 xl:grid-cols-[1fr_320px]">
      <section>
        <div class="flex items-center justify-between">
          <h2 class="text-lg font-semibold">Latest orders</h2>
          <a routerLink="/seller-hub/orders" class="text-sm font-semibold underline underline-offset-4">Manage orders</a>
        </div>
        <ul class="mt-4 space-y-3">
          @for (o of mine().slice(0, 5); track o.order.id) {
            <li class="flex items-center gap-4 rounded-2xl border border-neutral-200 p-4">
              <img [src]="o.lines[0].image" alt="" class="h-14 w-11 rounded-lg object-cover" />
              <div class="min-w-0 flex-1 text-sm">
                <p class="font-semibold">{{ o.order.id }} · {{ o.revenue | money }}</p>
                <p class="truncate text-xs text-neutral-500">{{ o.order.createdAt | date: 'd MMM, HH:mm' }} · {{ o.order.address.city }}</p>
              </div>
              <app-status-badge [status]="o.shipment.status" />
            </li>
          } @empty {
            <li class="rounded-2xl bg-paper p-8 text-center text-sm text-neutral-600">No orders yet. Great photos and fair prices help listings sell faster.</li>
          }
        </ul>
      </section>
      <section>
        <h2 class="text-lg font-semibold">Needs attention</h2>
        <ul class="mt-4 space-y-2 text-sm">
          <li><a routerLink="/seller-hub/orders" class="flex items-center justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Orders to dispatch</span><strong>{{ toDispatch() }}</strong></a></li>
          <li><a routerLink="/seller-hub/messages" class="flex items-center justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Unread messages</span><strong>{{ messages.unread() }}</strong></a></li>
          <li><a routerLink="/seller-hub/listings" class="flex items-center justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Sold-out listings</span><strong>{{ soldOut() }}</strong></a></li>
        </ul>
      </section>
    </div>
  `,
})
export class SellerOverview {
  private readonly auth = inject(AuthService);
  private readonly orders = inject(OrdersService);
  private readonly products = inject(ProductService);
  protected readonly messages = inject(MessagesService);

  private readonly sellerId = computed(() => this.auth.user()?.sellerId ?? '');
  /** Each order reduced to this shop's shipment, lines and revenue. */
  protected readonly mine = computed(() =>
    this.orders.forMyShop().map((order) => {
      const lines = order.lines.filter((l) => l.sellerId === this.sellerId());
      return { order, lines, shipment: order.shipments.find((s) => s.sellerId === this.sellerId())!, revenue: lines.reduce((s, l) => s + l.price * l.qty, 0) };
    }),
  );
  private readonly listings = computed(() => this.products.forSeller(this.sellerId()));
  protected readonly toDispatch = computed(() => this.mine().filter((m) => m.shipment.status === 'processing' && !m.order.cancelledAt).length);
  protected readonly soldOut = computed(() => this.listings().filter((p) => this.products.totalStock(p) === 0).length);
  protected readonly stats = computed(() => {
    const live = this.mine().filter((m) => !m.order.cancelledAt);
    const revenue = live.reduce((s, m) => s + m.revenue, 0);
    return [
      { label: 'Revenue', value: 'GH₵' + revenue.toLocaleString(), icon: 'chart' as const, link: '/seller-hub/orders' },
      { label: 'Items sold', value: live.reduce((s, m) => s + m.lines.reduce((n, l) => n + l.qty, 0), 0), icon: 'package' as const, link: '/seller-hub/orders' },
      { label: 'Active listings', value: this.listings().filter((p) => !p.paused && this.products.totalStock(p) > 0).length, icon: 'tag' as const, link: '/seller-hub/listings' },
      { label: 'To dispatch', value: this.toDispatch(), icon: 'truck' as const, link: '/seller-hub/orders' },
    ];
  });
}
