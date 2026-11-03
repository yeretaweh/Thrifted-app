import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { StatusBadge } from '../../components/account/order-status';
import { Icon } from '../../components/icon/icon';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { OrdersService, SHIPMENT_LABELS, SHIPMENT_STEPS, ShipmentStatus } from '../../services/orders.service';
import { UiService } from '../../services/ui.service';

const NEXT_ACTION: Partial<Record<ShipmentStatus, string>> = {
  processing: 'Mark as shipped',
  shipped: 'Out for delivery',
  'out-for-delivery': 'Mark as delivered',
};

@Component({
  selector: 'app-seller-orders',
  imports: [RouterLink, DatePipe, FormsModule, MoneyPipe, Icon, StatusBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="heading-display text-4xl">Orders</h1>
    <p class="mt-1 text-sm text-neutral-600">Update each order as it moves — buyers are notified at every step.</p>
    <div class="mt-6 flex gap-2 overflow-x-auto">
      @for (f of filters; track f.id) {
        <button type="button" (click)="filter.set(f.id)" class="chip shrink-0" [class]="filter() === f.id ? 'border-ink bg-ink text-white hover:text-white' : ''">{{ f.label }}</button>
      }
    </div>
    <ul class="mt-6 space-y-4">
      @for (o of visible(); track o.order.id) {
        <li class="rounded-2xl border border-neutral-200">
          <div class="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 px-5 py-4 text-sm">
            <div class="flex flex-wrap gap-x-8 gap-y-1">
              <div><p class="text-xs text-neutral-500">Order</p><p class="font-semibold">{{ o.order.id }}</p></div>
              <div><p class="text-xs text-neutral-500">Placed</p><p>{{ o.order.createdAt | date: 'd MMM, HH:mm' }}</p></div>
              <div><p class="text-xs text-neutral-500">Your items</p><p class="font-semibold">{{ o.revenue | money }}</p></div>
              <div><p class="text-xs text-neutral-500">Payment</p><app-status-badge [payment]="o.order.payment.status" /></div>
            </div>
            <app-status-badge [status]="o.shipment.status" />
          </div>
          <div class="grid gap-5 p-5 lg:grid-cols-[1fr_280px]">
            <ul class="space-y-3">
              @for (l of o.lines; track l.productId + l.size + l.color) {
                <li class="flex items-center gap-3 text-sm">
                  <img [src]="l.image" alt="" class="h-16 w-12 rounded-lg object-cover" />
                  <div class="min-w-0 flex-1">
                    <a [routerLink]="['/products', l.productId]" class="font-medium hover:underline">{{ l.title }}</a>
                    <p class="text-xs text-neutral-500">{{ l.optionLabel }}: {{ l.size }} · {{ l.color }} · Qty {{ l.qty }}</p>
                  </div>
                  <span class="font-medium">{{ l.price * l.qty | money }}</span>
                </li>
              }
            </ul>
            <div class="space-y-3 rounded-xl bg-neutral-50 p-4 text-sm">
              <div>
                <p class="text-xs text-neutral-500">Ship to</p>
                <p class="font-medium">{{ o.order.address.fullName }} · {{ o.order.address.phone }}</p>
                <p class="text-neutral-600">{{ o.order.address.street }}, {{ o.order.address.city }}, {{ o.order.address.region }}</p>
                <p class="mt-1 text-xs text-neutral-500">{{ o.order.delivery.label }}</p>
              </div>
              @if (next(o.shipment.status); as action) {
                @if (!o.order.cancelledAt) {
                  @if (o.shipment.status === 'processing') {
                    <input class="input bg-white py-2 text-xs" placeholder="Courier tracking no. (optional)" [ngModel]="tracking()[o.order.id] || ''" (ngModelChange)="setTracking(o.order.id, $event)" />
                  }
                  <button type="button" (click)="advance(o.order.id)" class="btn-primary w-full py-2.5 text-xs">{{ action }}</button>
                }
              } @else if (o.shipment.status === 'delivered') {
                <p class="flex items-center gap-1.5 font-medium text-emerald-700"><app-icon name="check-circle" class="size-4" /> Delivered {{ o.shipment.events[o.shipment.events.length - 1].at | date: 'd MMM' }}</p>
              }
              @if (o.order.cancelledAt) {
                <p class="text-xs text-neutral-600">Cancelled by the buyer — stock was returned to your listings.</p>
              }
            </div>
          </div>
        </li>
      } @empty {
        <li class="rounded-2xl bg-paper p-12 text-center text-sm text-neutral-600">No orders in this view.</li>
      }
    </ul>
  `,
})
export class SellerOrders {
  private readonly auth = inject(AuthService);
  private readonly orders = inject(OrdersService);
  private readonly ui = inject(UiService);

  protected readonly filter = signal<'todo' | 'transit' | 'done' | 'all'>('todo');
  protected readonly tracking = signal<Record<string, string>>({});
  protected readonly filters = [
    { id: 'todo' as const, label: 'To dispatch' },
    { id: 'transit' as const, label: 'In transit' },
    { id: 'done' as const, label: 'Completed' },
    { id: 'all' as const, label: 'All' },
  ];

  private readonly mine = computed(() => {
    const id = this.auth.user()?.sellerId;
    return this.orders.forMyShop().map((order) => {
      const lines = order.lines.filter((l) => l.sellerId === id);
      return { order, lines, shipment: order.shipments.find((s) => s.sellerId === id)!, revenue: lines.reduce((s, l) => s + l.price * l.qty, 0) };
    });
  });

  protected readonly visible = computed(() =>
    this.mine().filter(({ shipment: s }) => {
      switch (this.filter()) {
        case 'todo': return s.status === 'processing';
        case 'transit': return s.status === 'shipped' || s.status === 'out-for-delivery';
        case 'done': return s.status === 'delivered' || s.status === 'cancelled';
        default: return true;
      }
    }),
  );

  protected next(status: ShipmentStatus): string | undefined {
    return NEXT_ACTION[status];
  }

  protected setTracking(id: string, value: string): void {
    this.tracking.update((t) => ({ ...t, [id]: value }));
  }

  protected advance(orderId: string): void {
    const result = this.orders.advanceShipment(orderId, this.tracking()[orderId]?.trim() || undefined);
    if (!result.ok) {
      this.ui.toast(result.error, { tone: 'error' });
      return;
    }
    const o = this.mine().find((m) => m.order.id === orderId)!;
    this.ui.toast(`${orderId}: ${SHIPMENT_LABELS[o.shipment.status]} — the buyer has been notified.`);
  }

  protected readonly steps = SHIPMENT_STEPS;
}
