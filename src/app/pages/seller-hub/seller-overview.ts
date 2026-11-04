import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Icon } from '../../components/icon/icon';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Api } from '../../core/api';
import { MessagesService } from '../../services/messages.service';
import { OrdersService } from '../../services/orders.service';

/** `GET /api/v1/sellers/me/dashboard` — computed server-side from this shop's own order lines. */
interface Dashboard {
  revenue: number;
  unitsSold: number;
  last30Days: { revenue: number; units: number };
  orders: { toDispatch: number; inTransit: number; delivered: number; cancelled: number };
  listings: { active: number; paused: number; soldOut: number; draft: number; lowStock: number };
  rating: { average: number; count: number };
  salesByDay: { day: string; revenue: number; units: number }[];
  topProducts: { productId: string; title: string; units: number; revenue: number }[];
}

@Component({
  selector: 'app-seller-overview',
  imports: [RouterLink, DatePipe, MoneyPipe, Icon, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Shop overview</h1>
    <p class="mt-1 text-sm text-neutral-600">Sales and activity from confirmed orders on Taweh.@if (d(); as x) { Last 30 days: <strong class="text-ink">{{ x.last30Days.revenue | money }}</strong> from {{ x.last30Days.units }} {{ x.last30Days.units === 1 ? 'item' : 'items' }}.}</p>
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
          <li><a routerLink="/seller-hub/listings" class="flex items-center justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Low stock (1–2 left)</span><strong>{{ d()?.listings?.lowStock ?? 0 }}</strong></a></li>
        </ul>
        @if (d()?.topProducts?.length) {
          <h2 class="mt-8 text-lg font-semibold">Best sellers</h2>
          <ol class="mt-4 space-y-2 text-sm">
            @for (t of d()!.topProducts; track t.productId) {
              <li class="flex items-center justify-between gap-3 rounded-xl bg-neutral-50 p-3"><a [routerLink]="['/products', t.productId]" class="truncate hover:underline">{{ t.title }}</a><span class="shrink-0 text-neutral-600">{{ t.units }} sold</span></li>
            }
          </ol>
        }
        @if (d(); as x) {
          <p class="mt-6 text-sm text-neutral-600">Shop rating: <strong class="text-ink">{{ x.rating.count ? x.rating.average + ' ★' : 'no reviews yet' }}</strong>@if (x.rating.count) { from {{ x.rating.count }} reviews}</p>
        }
      </section>
    </div>
  `,
})
export class SellerOverview {
  private readonly api = inject(Api);
  private readonly orders = inject(OrdersService);
  protected readonly messages = inject(MessagesService);
  protected readonly d = signal<Dashboard | null>(null);

  /** Latest orders, already scoped by the API to this shop's shipment and lines. */
  protected readonly mine = computed(() => this.orders.forMyShop().map((order) => ({ order, lines: order.lines, shipment: order.shipment, revenue: order.subtotal })));
  protected readonly toDispatch = computed(() => this.d()?.orders.toDispatch ?? 0);
  protected readonly soldOut = computed(() => this.d()?.listings.soldOut ?? 0);
  protected readonly stats = computed(() => {
    const d = this.d();
    return [
      { label: 'Revenue', value: 'GH₵' + (d?.revenue ?? 0).toLocaleString(), icon: 'chart' as const, link: '/seller-hub/orders' },
      { label: 'Items sold', value: d?.unitsSold ?? 0, icon: 'package' as const, link: '/seller-hub/orders' },
      { label: 'Active listings', value: d?.listings.active ?? 0, icon: 'tag' as const, link: '/seller-hub/listings' },
      { label: 'To dispatch', value: this.toDispatch(), icon: 'truck' as const, link: '/seller-hub/orders' },
    ];
  });

  constructor() {
    // Refresh whenever the order list changes (new order, shipment update pushed over the socket).
    effect(() => {
      this.orders.forMyShop();
      untracked(() => this.api.get<Dashboard>('/sellers/me/dashboard').then((d) => this.d.set(d)).catch(() => undefined));
    });
  }
}
