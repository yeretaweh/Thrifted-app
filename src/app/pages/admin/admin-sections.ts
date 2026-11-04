import { ChangeDetectionStrategy, Component, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Api, ApiError, PageMeta } from '../../core/api';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Order } from '../../services/orders.service';
import { ProductDto } from '../../services/product.service';
import { UiService } from '../../services/ui.service';

/** Shared by the admin pages: paged lists with a search box and status filter, and actions that toast their outcome. */
@Injectable({ providedIn: 'root' })
class AdminApi {
  private readonly api = inject(Api);
  private readonly ui = inject(UiService);

  list<T, M = PageMeta>(path: string, q: Record<string, string | number | undefined>) {
    return this.api.page<T, M>(path, q);
  }

  get<T>(path: string) {
    return this.api.get<T>(path);
  }

  async act<T>(call: (api: Api) => Promise<T>, success: string): Promise<T | null> {
    try {
      const r = await call(this.api);
      this.ui.toast(success);
      return r;
    } catch (err) {
      this.ui.toast(ApiError.from(err).message, { tone: 'error' });
      return null;
    }
  }
}

/** A paged, filterable list that reloads when its query changes. */
function pagedList<T, M = PageMeta>(admin: AdminApi, path: string) {
  const q = signal('');
  const status = signal('');
  const page = signal(1);
  const rows = signal<T[]>([]);
  const meta = signal<(PageMeta & M) | null>(null);
  const loading = signal(false);
  const reload = () => {
    loading.set(true);
    admin
      .list<T, PageMeta & M>(path, { q: q().trim() || undefined, status: status() || undefined, page: page(), limit: 25 })
      .then((r) => {
        rows.set(r.data);
        meta.set(r.meta);
      })
      .catch(() => rows.set([]))
      .finally(() => loading.set(false));
  };
  effect(() => {
    q();
    status();
    page();
    untracked(reload);
  });
  return { q, status, page, rows, meta, loading, reload };
}

const TABLE = 'w-full text-left text-sm [&_td]:px-3 [&_td]:py-3 [&_td]:align-top [&_th]:px-3 [&_th]:py-2 [&_th]:text-xs [&_th]:font-semibold [&_th]:text-neutral-500 [&_tr]:border-b [&_tr]:border-neutral-100';

const PAGER = `
  @if (list.meta(); as m) {
    @if (m.totalPages > 1) {
      <div class="mt-4 flex items-center justify-between text-sm">
        <span class="text-neutral-500">{{ m.total }} results · page {{ m.page }} of {{ m.totalPages }}</span>
        <div class="flex gap-2">
          <button type="button" class="btn-outline px-3 py-1.5 text-xs" [disabled]="m.page <= 1" (click)="list.page.set(m.page - 1)">Previous</button>
          <button type="button" class="btn-outline px-3 py-1.5 text-xs" [disabled]="!m.hasNext" (click)="list.page.set(m.page + 1)">Next</button>
        </div>
      </div>
    }
  }`;

// ── Overview ─────────────────────────────────────────────────

interface Overview {
  users: { role: string; status: string; count: number }[];
  listings: Record<string, number>;
  ordersToday: number;
  last30Days: { gmv: number; orders: number };
  pendingPayment: number;
  openReports: number;
  failedRefunds: number;
  failedPayments: number;
}

@Component({
  selector: 'app-admin-overview',
  imports: [RouterLink, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Marketplace overview</h1>
    @if (data(); as d) {
      <div class="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div class="rounded-2xl border border-neutral-200 p-5"><p class="text-2xl font-bold">{{ d.last30Days.gmv | money }}</p><p class="text-sm text-neutral-600">GMV, last 30 days</p></div>
        <div class="rounded-2xl border border-neutral-200 p-5"><p class="text-2xl font-bold">{{ d.last30Days.orders }}</p><p class="text-sm text-neutral-600">Confirmed orders, 30 days</p></div>
        <div class="rounded-2xl border border-neutral-200 p-5"><p class="text-2xl font-bold">{{ d.ordersToday }}</p><p class="text-sm text-neutral-600">Orders today</p></div>
        <div class="rounded-2xl border border-neutral-200 p-5"><p class="text-2xl font-bold">{{ d.listings['active'] || 0 }}</p><p class="text-sm text-neutral-600">Live listings</p></div>
      </div>
      <h2 class="mt-10 text-lg font-semibold">Needs attention</h2>
      <ul class="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <li><a routerLink="/admin/reports" class="flex justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Open reports</span><strong>{{ d.openReports }}</strong></a></li>
        <li><a routerLink="/admin/payments" class="flex justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Failed refunds (need retry)</span><strong [class.text-red-700]="d.failedRefunds">{{ d.failedRefunds }}</strong></a></li>
        <li><a routerLink="/admin/orders" class="flex justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Orders awaiting payment</span><strong>{{ d.pendingPayment }}</strong></a></li>
        <li><a routerLink="/admin/payments" class="flex justify-between rounded-xl bg-neutral-50 p-4 hover:bg-neutral-100"><span>Failed payments, 30 days</span><strong>{{ d.failedPayments }}</strong></a></li>
      </ul>
      <h2 class="mt-10 text-lg font-semibold">Accounts</h2>
      <ul class="mt-4 flex flex-wrap gap-2 text-sm">
        @for (u of d.users; track u.role + u.status) {
          <li class="rounded-full bg-neutral-100 px-3 py-1.5"><strong>{{ u.count }}</strong> {{ u.role }}{{ u.count === 1 ? '' : 's' }}@if (u.status !== 'active') { ({{ u.status }})}</li>
        }
      </ul>
    } @else {
      <p class="mt-6 text-sm text-neutral-500">Loading…</p>
    }
  `,
})
export class AdminOverview {
  protected readonly data = signal<Overview | null>(null);
  constructor() {
    inject(AdminApi).get<Overview>('/admin/overview').then((d) => this.data.set(d));
  }
}

// ── Users & shops ────────────────────────────────────────────

interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  status: 'active' | 'suspended';
  emailVerified: boolean;
  createdAt: string;
  orders: number;
  shop?: { id: string; name: string; verified: boolean; sales: number };
}

@Component({
  selector: 'app-admin-users',
  imports: [FormsModule, DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Users & shops</h1>
    <div class="mt-6 flex flex-wrap gap-2">
      <input class="input max-w-xs" placeholder="Search name or email" [ngModel]="list.q()" (ngModelChange)="list.q.set($event); list.page.set(1)" name="q" />
      <select class="input max-w-40" [ngModel]="list.status()" (ngModelChange)="list.status.set($event); list.page.set(1)" name="status">
        <option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option>
      </select>
    </div>
    <div class="mt-4 overflow-x-auto">
      <table [class]="table">
        <thead><tr><th>Account</th><th>Role</th><th>Joined</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (u of list.rows(); track u.id) {
            <tr>
              <td><p class="font-medium">{{ u.name }}</p><p class="text-xs text-neutral-500">{{ u.email }}{{ u.emailVerified ? '' : ' · unverified' }}</p>
                @if (u.shop) {<p class="text-xs"><a [routerLink]="['/sellers', u.shop.id]" class="underline">{{ u.shop.name }}</a> · {{ u.shop.sales }} sold{{ u.shop.verified ? ' · verified' : '' }}</p>}
              </td>
              <td class="capitalize">{{ u.role }}</td>
              <td>{{ u.createdAt | date: 'd MMM y' }}</td>
              <td><span [class]="u.status === 'active' ? 'text-emerald-700' : 'font-semibold text-red-700'">{{ u.status }}</span></td>
              <td class="text-right whitespace-nowrap">
                @if (u.shop) {
                  <button type="button" class="btn-outline mr-1 px-3 py-1 text-xs" (click)="verify(u)">{{ u.shop.verified ? 'Unverify shop' : 'Verify shop' }}</button>
                }
                @if (u.role !== 'admin') {
                  <button type="button" class="btn-outline px-3 py-1 text-xs" [class.text-red-700]="u.status === 'active'" (click)="toggle(u)">{{ u.status === 'active' ? 'Suspend' : 'Reactivate' }}</button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="py-10 text-center text-neutral-500">{{ list.loading() ? 'Loading…' : 'No accounts match.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
    ${PAGER}
  `,
})
export class AdminUsers {
  private readonly admin = inject(AdminApi);
  protected readonly table = TABLE;
  protected readonly list = pagedList<AdminUser>(this.admin, '/admin/users');

  protected async toggle(u: AdminUser): Promise<void> {
    const next = u.status === 'active' ? 'suspended' : 'active';
    const reason = next === 'suspended' ? prompt(`Why are you suspending ${u.email}? They will be signed out everywhere.`) : '';
    if (reason === null) return;
    if (await this.admin.act((api) => api.patch(`/admin/users/${u.id}/status`, { status: next, reason: reason || undefined }), next === 'suspended' ? 'Account suspended' : 'Account reactivated')) this.list.reload();
  }

  protected async verify(u: AdminUser): Promise<void> {
    if (await this.admin.act((api) => api.patch(`/admin/sellers/${u.shop!.id}/verification`, { verified: !u.shop!.verified }), u.shop!.verified ? 'Verification removed' : 'Shop verified')) this.list.reload();
  }
}

// ── Listings moderation ──────────────────────────────────────

@Component({
  selector: 'app-admin-listings',
  imports: [FormsModule, RouterLink, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Listings</h1>
    <div class="mt-6 flex flex-wrap gap-2">
      <input class="input max-w-xs" placeholder="Search title, brand, id or shop id" [ngModel]="list.q()" (ngModelChange)="list.q.set($event); list.page.set(1)" name="q" />
      <select class="input max-w-40" [ngModel]="list.status()" (ngModelChange)="list.status.set($event); list.page.set(1)" name="status">
        <option value="">All</option><option value="active">Live</option><option value="paused">Paused</option><option value="draft">Draft</option><option value="removed">Removed</option><option value="archived">Archived</option>
      </select>
    </div>
    <div class="mt-4 overflow-x-auto">
      <table [class]="table">
        <thead><tr><th>Listing</th><th>Shop</th><th>Price</th><th>Stock</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (p of list.rows(); track p.id) {
            <tr>
              <td class="flex items-center gap-3"><img [src]="p.images[0]?.thumb" alt="" class="h-12 w-10 rounded object-cover" /><span><a [routerLink]="['/products', p.id]" class="font-medium hover:underline">{{ p.title }}</a><span class="block text-xs text-neutral-500">{{ p.brand }} · {{ p.id }}</span></span></td>
              <td><a [routerLink]="['/sellers', p.sellerId]" class="underline">{{ p.sellerId }}</a></td>
              <td>{{ p.price | money }}</td>
              <td>{{ p.totalStock }}</td>
              <td>{{ p.status }}@if (p.moderationNote) {<span class="block text-xs text-red-700">{{ p.moderationNote }}</span>}</td>
              <td class="text-right">
                @if (p.status === 'removed') {
                  <button type="button" class="btn-outline px-3 py-1 text-xs" (click)="moderate(p, 'restore')">Restore</button>
                } @else if (p.status !== 'archived') {
                  <button type="button" class="btn-outline px-3 py-1 text-xs text-red-700" (click)="moderate(p, 'remove')">Remove</button>
                }
              </td>
            </tr>
          } @empty {
            <tr><td colspan="6" class="py-10 text-center text-neutral-500">{{ list.loading() ? 'Loading…' : 'No listings match.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
    ${PAGER}
  `,
})
export class AdminListings {
  private readonly admin = inject(AdminApi);
  protected readonly table = TABLE;
  protected readonly list = pagedList<ProductDto>(this.admin, '/admin/products');

  protected async moderate(p: ProductDto, action: 'remove' | 'restore'): Promise<void> {
    const note = action === 'remove' ? prompt('Reason shown to the seller:', 'This listing does not meet our marketplace guidelines.') : undefined;
    if (note === null) return;
    if (await this.admin.act((api) => api.post(`/admin/products/${p.id}/moderate`, { action, note: note || undefined }), action === 'remove' ? 'Listing removed — the seller has been notified' : 'Listing restored (paused)')) this.list.reload();
  }
}

// ── Orders ───────────────────────────────────────────────────

interface AdminOrderDetail extends Order {
  payments: { reference: string; provider: string; status: string; amount: number; channelDetail?: string; failureReason?: string; createdAt: string; refunds: { id: string; status: string; amount: number; reason: string }[] }[];
}

@Component({
  selector: 'app-admin-orders',
  imports: [FormsModule, DatePipe, MoneyPipe, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Orders</h1>
    <div class="mt-6 flex flex-wrap gap-2">
      <input class="input max-w-xs" placeholder="Order number or buyer email" [ngModel]="list.q()" (ngModelChange)="list.q.set($event); list.page.set(1)" name="q" />
      <select class="input max-w-48" [ngModel]="list.status()" (ngModelChange)="list.status.set($event); list.page.set(1)" name="status">
        <option value="">All</option><option value="pending-payment">Awaiting payment</option><option value="confirmed">Confirmed</option><option value="completed">Completed</option><option value="cancelled">Cancelled</option>
      </select>
    </div>
    <div class="mt-4 overflow-x-auto">
      <table [class]="table">
        <thead><tr><th>Order</th><th>Buyer</th><th>Total</th><th>Payment</th><th>Status</th><th></th></tr></thead>
        <tbody>
          @for (o of list.rows(); track o.id) {
            <tr>
              <td><p class="font-medium">{{ o.id }}</p><p class="text-xs text-neutral-500">{{ o.createdAt | date: 'd MMM y, HH:mm' }}</p></td>
              <td class="text-xs">{{ o.email }}<br />{{ o.address.city }}, {{ o.address.region }}</td>
              <td>{{ o.total | money }}</td>
              <td><app-status-badge [payment]="o.payment.status" [method]="o.payment.method" /></td>
              <td class="capitalize">{{ o.status.replace('-', ' ') }}</td>
              <td class="text-right"><button type="button" class="btn-outline px-3 py-1 text-xs" (click)="open(o.id)">Details</button></td>
            </tr>
            @if (detail()?.id === o.id) {
              <tr><td colspan="6" class="bg-neutral-50">
                @let d = detail()!;
                <div class="grid gap-4 p-2 text-xs sm:grid-cols-2">
                  <div>
                    <p class="font-semibold">Items</p>
                    @for (l of d.lines; track l.productId + l.size + l.color) {
                      <p>{{ l.qty }} × {{ l.brand }} {{ l.title }} ({{ l.size }}, {{ l.color }}) — {{ l.price | money }} · {{ l.sellerId }}</p>
                    }
                    <p class="mt-2 font-semibold">Shipments</p>
                    @for (s of d.shipments; track s.sellerId) {
                      <p>{{ s.sellerId }}: {{ s.status }}{{ s.trackingNumber ? ' · ' + s.trackingNumber : '' }}</p>
                    }
                  </div>
                  <div>
                    <p class="font-semibold">Payment attempts</p>
                    @for (p of d.payments; track p.reference) {
                      <p>{{ p.reference }} · {{ p.provider }} · <strong>{{ p.status }}</strong> · {{ p.amount | money }}{{ p.channelDetail ? ' · ' + p.channelDetail : '' }}{{ p.failureReason ? ' · ' + p.failureReason : '' }}</p>
                      @for (r of p.refunds; track r.id) {
                        <p class="pl-3" [class.text-red-700]="r.status === 'failed'">↳ refund {{ r.amount | money }}: {{ r.status }} ({{ r.reason }})</p>
                      }
                    } @empty {
                      <p class="text-neutral-500">None yet.</p>
                    }
                    <div class="mt-3 flex gap-2">
                      @if (d.status !== 'cancelled' && d.status !== 'completed') {
                        <button type="button" class="btn-outline px-3 py-1 text-xs text-red-700" (click)="cancel(d)">Cancel & refund</button>
                      }
                      @if (hasFailedRefund(d)) {
                        <button type="button" class="btn-outline px-3 py-1 text-xs" (click)="retryRefund(d)">Retry refund</button>
                      }
                    </div>
                  </div>
                </div>
              </td></tr>
            }
          } @empty {
            <tr><td colspan="6" class="py-10 text-center text-neutral-500">{{ list.loading() ? 'Loading…' : 'No orders match.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
    ${PAGER}
  `,
})
export class AdminOrders {
  private readonly admin = inject(AdminApi);
  protected readonly table = TABLE;
  protected readonly list = pagedList<Order>(this.admin, '/admin/orders');
  protected readonly detail = signal<AdminOrderDetail | null>(null);

  protected async open(id: string): Promise<void> {
    if (this.detail()?.id === id) return this.detail.set(null);
    this.detail.set(await this.admin.get<AdminOrderDetail>(`/admin/orders/${id}`));
  }

  protected hasFailedRefund(d: AdminOrderDetail): boolean {
    return d.status === 'cancelled' && d.payments.some((p) => p.refunds.some((r) => r.status === 'failed'));
  }

  protected async cancel(d: AdminOrderDetail): Promise<void> {
    const reason = prompt(`Cancel ${d.id}? Stock is returned and any payment refunded. Reason (shown to buyer and sellers):`);
    if (!reason || reason.trim().length < 3) return;
    const r = await this.admin.act((api) => api.post<AdminOrderDetail>(`/admin/orders/${d.id}/cancel`, { reason: reason.trim() }), 'Order cancelled');
    if (r) {
      this.detail.set(r);
      this.list.reload();
    }
  }

  protected async retryRefund(d: AdminOrderDetail): Promise<void> {
    const r = await this.admin.act((api) => api.post<AdminOrderDetail>(`/admin/orders/${d.id}/refund`), 'Refund retried');
    if (r) this.detail.set(r);
  }
}

// ── Payments ─────────────────────────────────────────────────

interface AdminPayment {
  reference: string;
  order: string;
  email: string;
  provider: string;
  status: string;
  amount: number;
  channelDetail?: string;
  failureReason?: string;
  createdAt: string;
  refunds: { status: string; amount: number }[];
}

@Component({
  selector: 'app-admin-payments',
  imports: [FormsModule, DatePipe, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Payments</h1>
    @if (list.meta()?.totals; as totals) {
      <div class="mt-6 flex flex-wrap gap-2 text-sm">
        @for (t of entries(totals); track t[0]) {
          <span class="rounded-full bg-neutral-100 px-3 py-1.5"><strong>{{ t[1].count }}</strong> {{ t[0] }} · {{ t[1].amount | money }}</span>
        }
      </div>
    }
    <div class="mt-4 flex flex-wrap gap-2">
      <input class="input max-w-xs" placeholder="Payment reference" [ngModel]="list.q()" (ngModelChange)="list.q.set($event); list.page.set(1)" name="q" />
      <select class="input max-w-40" [ngModel]="list.status()" (ngModelChange)="list.status.set($event); list.page.set(1)" name="status">
        <option value="">All</option><option value="pending">Pending</option><option value="success">Success</option><option value="failed">Failed</option><option value="abandoned">Abandoned</option><option value="refunded">Refunded</option>
      </select>
    </div>
    <div class="mt-4 overflow-x-auto">
      <table [class]="table">
        <thead><tr><th>Reference</th><th>Order</th><th>Amount</th><th>Status</th><th>Detail</th></tr></thead>
        <tbody>
          @for (p of list.rows(); track p.reference) {
            <tr>
              <td><p class="font-mono text-xs">{{ p.reference }}</p><p class="text-xs text-neutral-500">{{ p.provider }} · {{ p.createdAt | date: 'd MMM, HH:mm' }}</p></td>
              <td class="text-xs">{{ p.order }}<br />{{ p.email }}</td>
              <td>{{ p.amount | money }}</td>
              <td><strong [class.text-red-700]="p.status === 'failed'" [class.text-emerald-700]="p.status === 'success'">{{ p.status }}</strong>
                @for (r of p.refunds; track $index) {<span class="block text-xs" [class.text-red-700]="r.status === 'failed'">refund {{ r.status }}</span>}
              </td>
              <td class="text-xs">{{ p.channelDetail ?? '' }} {{ p.failureReason ?? '' }}</td>
            </tr>
          } @empty {
            <tr><td colspan="5" class="py-10 text-center text-neutral-500">{{ list.loading() ? 'Loading…' : 'No payments match.' }}</td></tr>
          }
        </tbody>
      </table>
    </div>
    ${PAGER}
  `,
})
export class AdminPayments {
  private readonly admin = inject(AdminApi);
  protected readonly table = TABLE;
  protected readonly list = pagedList<AdminPayment, { totals: Record<string, { count: number; amount: number }> }>(this.admin, '/admin/payments');
  protected entries = (o: Record<string, { count: number; amount: number }>) => Object.entries(o);
}

// ── Reports ──────────────────────────────────────────────────

interface AdminReport {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string;
  status: string;
  reporter: { name: string; email: string };
  handledBy?: string;
  resolutionNote?: string;
  createdAt: string;
}

@Component({
  selector: 'app-admin-reports',
  imports: [FormsModule, DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Reports & complaints</h1>
    <div class="mt-6 flex gap-2">
      <select class="input max-w-48" [ngModel]="list.status()" (ngModelChange)="list.status.set($event); list.page.set(1)" name="status">
        <option value="">All</option><option value="open">Open</option><option value="in-review">In review</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option>
      </select>
    </div>
    <ul class="mt-4 space-y-3">
      @for (r of list.rows(); track r.id) {
        <li class="rounded-2xl border border-neutral-200 p-4 text-sm">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p class="font-semibold capitalize">{{ r.reason.replace('-', ' ') }} · {{ r.targetType }}
                @if (link(r); as l) {<a [routerLink]="l" class="ml-1 font-normal underline">{{ r.targetId }}</a>} @else {<span class="ml-1 font-normal text-neutral-500">{{ r.targetId }}</span>}
              </p>
              <p class="text-xs text-neutral-500">By {{ r.reporter.name }} ({{ r.reporter.email }}) · {{ r.createdAt | date: 'd MMM y, HH:mm' }}</p>
            </div>
            <span class="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-semibold">{{ r.status }}</span>
          </div>
          @if (r.details) {<p class="mt-2 text-neutral-700">{{ r.details }}</p>}
          @if (r.resolutionNote) {<p class="mt-2 text-xs text-neutral-500">Note{{ r.handledBy ? ' by ' + r.handledBy : '' }}: {{ r.resolutionNote }}</p>}
          @if (r.status === 'open' || r.status === 'in-review') {
            <div class="mt-3 flex gap-2">
              @if (r.status === 'open') {<button type="button" class="btn-outline px-3 py-1 text-xs" (click)="resolve(r, 'in-review')">Start review</button>}
              <button type="button" class="btn-outline px-3 py-1 text-xs" (click)="resolve(r, 'resolved')">Resolve</button>
              <button type="button" class="btn-outline px-3 py-1 text-xs" (click)="resolve(r, 'dismissed')">Dismiss</button>
            </div>
          }
        </li>
      } @empty {
        <li class="rounded-2xl bg-paper p-10 text-center text-neutral-500">{{ list.loading() ? 'Loading…' : 'Nothing to review.' }}</li>
      }
    </ul>
    ${PAGER}
  `,
})
export class AdminReports {
  private readonly admin = inject(AdminApi);
  protected readonly list = pagedList<AdminReport>(this.admin, '/admin/reports');

  protected link(r: AdminReport): string[] | null {
    if (r.targetType === 'product') return ['/products', r.targetId];
    if (r.targetType === 'seller') return ['/sellers', r.targetId];
    return null;
  }

  protected async resolve(r: AdminReport, status: 'in-review' | 'resolved' | 'dismissed'): Promise<void> {
    const note = status === 'in-review' ? undefined : prompt(status === 'resolved' ? 'What action was taken? (sent to the reporter)' : 'Why was it dismissed? (sent to the reporter)');
    if (note === null) return;
    if (await this.admin.act((api) => api.patch(`/admin/reports/${r.id}`, { status, resolutionNote: note || undefined }), 'Report updated')) this.list.reload();
  }
}

// ── Promotions ───────────────────────────────────────────────

interface Promotion {
  id: string;
  code: string;
  description: string;
  type: 'percent' | 'fixed';
  value: number;
  minSubtotal?: number;
  maxRedemptions?: number;
  perUserLimit?: number;
  endsAt?: string;
  redemptionCount: number;
  active: boolean;
}

@Component({
  selector: 'app-admin-promotions',
  imports: [FormsModule, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Promotions</h1>
    <form (submit)="$event.preventDefault(); create()" class="mt-6 grid gap-3 rounded-2xl border border-neutral-200 p-5 sm:grid-cols-3">
      <label><span class="label">Code</span><input class="input uppercase" [(ngModel)]="draft.code" name="code" required maxlength="30" /></label>
      <label class="sm:col-span-2"><span class="label">Description</span><input class="input" [(ngModel)]="draft.description" name="description" required maxlength="120" /></label>
      <label><span class="label">Type</span><select class="input" [(ngModel)]="draft.type" name="type"><option value="percent">Percent off</option><option value="fixed">Cedis off</option></select></label>
      <label><span class="label">{{ draft.type === 'percent' ? 'Percent' : 'Amount (GH₵)' }}</span><input class="input" type="number" min="1" [(ngModel)]="draft.value" name="value" required /></label>
      <label><span class="label">Minimum subtotal (GH₵)</span><input class="input" type="number" min="0" [(ngModel)]="draft.minSubtotal" name="min" /></label>
      <label><span class="label">Total uses</span><input class="input" type="number" min="1" [(ngModel)]="draft.maxRedemptions" name="max" /></label>
      <label><span class="label">Uses per shopper</span><input class="input" type="number" min="1" [(ngModel)]="draft.perUserLimit" name="per" /></label>
      <label><span class="label">Ends</span><input class="input" type="date" [(ngModel)]="draft.endsAt" name="ends" /></label>
      <button type="submit" class="btn-primary sm:col-span-3">Create promotion</button>
    </form>
    <ul class="mt-6 space-y-2 text-sm">
      @for (p of promos(); track p.id) {
        <li class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200 p-4">
          <span><strong class="font-mono">{{ p.code }}</strong> · {{ p.description }}
            <span class="block text-xs text-neutral-500">{{ p.type === 'percent' ? p.value + '%' : 'GH₵' + p.value }} off{{ p.minSubtotal ? ' over GH₵' + p.minSubtotal : '' }} · used {{ p.redemptionCount }}{{ p.maxRedemptions ? '/' + p.maxRedemptions : '' }}{{ p.endsAt ? ' · ends ' + (p.endsAt | date: 'd MMM y') : '' }}</span>
          </span>
          <button type="button" class="btn-outline px-3 py-1 text-xs" (click)="toggle(p)">{{ p.active ? 'Deactivate' : 'Activate' }}</button>
        </li>
      }
    </ul>
  `,
})
export class AdminPromotions {
  private readonly admin = inject(AdminApi);
  protected readonly promos = signal<Promotion[]>([]);
  protected draft = this.blank();

  constructor() {
    void this.reload();
  }

  private blank() {
    return { code: '', description: '', type: 'percent' as 'percent' | 'fixed', value: 10, minSubtotal: null as number | null, maxRedemptions: null as number | null, perUserLimit: null as number | null, endsAt: '' };
  }

  private async reload(): Promise<void> {
    this.promos.set(await this.admin.get<Promotion[]>('/admin/promotions'));
  }

  protected async create(): Promise<void> {
    const d = this.draft;
    const body = { ...d, code: d.code.trim().toUpperCase(), minSubtotal: d.minSubtotal || undefined, maxRedemptions: d.maxRedemptions || undefined, perUserLimit: d.perUserLimit || undefined, endsAt: d.endsAt ? new Date(`${d.endsAt}T23:59:59`).toISOString() : undefined };
    if (await this.admin.act((api) => api.post('/admin/promotions', body), `${body.code} created`)) {
      this.draft = this.blank();
      await this.reload();
    }
  }

  protected async toggle(p: Promotion): Promise<void> {
    const { id, redemptionCount: _r, ...rest } = p;
    if (await this.admin.act((api) => api.patch(`/admin/promotions/${id}`, { ...rest, active: !p.active }), p.active ? 'Deactivated' : 'Activated')) await this.reload();
  }
}

