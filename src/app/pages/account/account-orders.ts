import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Icon } from '../../components/icon/icon';
import { MoneyPipe } from '../../pipes/money.pipe';
import { canCancel, Order, orderStatus, OrdersService } from '../../services/orders.service';

type Filter = 'all' | 'active' | 'delivered' | 'cancelled';

@Component({
  selector: 'app-account-orders',
  imports: [RouterLink, DatePipe, MoneyPipe, Icon, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">My orders</h1>
    <p class="mt-1 text-sm text-neutral-600">Track deliveries, check payment status and manage your purchases.</p>

    <div class="mt-6 flex gap-2 overflow-x-auto" role="tablist">
      @for (f of filters; track f.id) {
        <button type="button" role="tab" [attr.aria-selected]="filter() === f.id" (click)="filter.set(f.id)" class="chip shrink-0" [class]="filter() === f.id ? 'border-ink bg-ink text-white hover:text-white' : ''">
          {{ f.label }} <span class="opacity-60">{{ count(f.id) }}</span>
        </button>
      }
    </div>

    <ul class="mt-6 space-y-4">
      @for (o of visible(); track o.id) {
        <li class="rounded-2xl border border-neutral-200">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4 text-sm">
            <div class="flex flex-wrap gap-x-8 gap-y-1">
              <div><p class="text-xs text-neutral-500">Order</p><p class="font-semibold">{{ o.id }}</p></div>
              <div><p class="text-xs text-neutral-500">Placed</p><p class="font-medium">{{ o.createdAt | date: 'd MMM y' }}</p></div>
              <div><p class="text-xs text-neutral-500">Total</p><p class="font-medium">{{ o.total | money }}</p></div>
              <div><p class="text-xs text-neutral-500">Payment</p><app-status-badge [payment]="o.payment.status" /></div>
            </div>
            <app-status-badge [status]="status(o)" />
          </div>
          <div class="flex flex-wrap items-center gap-4 px-5 py-4">
            <div class="flex -space-x-3">
              @for (l of o.lines.slice(0, 4); track $index) {
                <img [src]="l.image" [alt]="l.title" class="h-16 w-12 rounded-lg border-2 border-white object-cover" />
              }
            </div>
            <p class="min-w-0 flex-1 text-sm text-neutral-700">
              {{ o.lines[0].title }}@if (o.lines.length > 1) {<span class="text-neutral-500"> + {{ o.lines.length - 1 }} more</span>}
              <span class="block text-xs text-neutral-500">
                @switch (status(o)) {
                  @case ('cancelled') { Cancelled {{ o.cancelledAt | date: 'd MMM' }} }
                  @case ('delivered') { Delivered }
                  @default { Estimated delivery {{ o.delivery.etaFrom | date: 'EEE d MMM' }}@if (o.delivery.etaFrom !== o.delivery.etaTo) { – {{ o.delivery.etaTo | date: 'EEE d MMM' }}} }
                }
              </span>
            </p>
            <div class="flex gap-2">
              <a [routerLink]="['/account/orders', o.id]" class="btn-primary px-4 py-2 text-xs">{{ status(o) === 'cancelled' || status(o) === 'delivered' ? 'View details' : 'Track order' }}</a>
              @if (cancellable(o)) {
                <a [routerLink]="['/account/orders', o.id]" [queryParams]="{ cancel: 1 }" class="btn-outline px-4 py-2 text-xs">Cancel</a>
              }
            </div>
          </div>
        </li>
      } @empty {
        <li class="flex flex-col items-center rounded-2xl bg-paper px-6 py-14 text-center">
          <app-icon name="package" class="size-10 text-neutral-300" />
          <p class="mt-3 font-semibold">{{ filter() === 'all' ? 'No orders yet' : 'No ' + filter() + ' orders' }}</p>
          <p class="mt-1 text-sm text-neutral-600">When you buy something, you'll be able to track it here.</p>
          <a routerLink="/" class="btn-primary mt-5">Start shopping</a>
        </li>
      }
    </ul>
  `,
})
export class AccountOrders {
  private readonly orders = inject(OrdersService);
  protected readonly filter = signal<Filter>('all');
  protected readonly status = orderStatus;
  protected readonly cancellable = canCancel;
  protected readonly filters: { id: Filter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'active', label: 'Active' },
    { id: 'delivered', label: 'Delivered' },
    { id: 'cancelled', label: 'Cancelled' },
  ];

  private matches(o: Order, f: Filter): boolean {
    const s = orderStatus(o);
    return f === 'all' || (f === 'active' ? s !== 'delivered' && s !== 'cancelled' : s === f);
  }

  protected count(f: Filter): number {
    return this.orders.mine().filter((o) => this.matches(o, f)).length;
  }

  protected readonly visible = computed(() => this.orders.mine().filter((o) => this.matches(o, this.filter())));
}
