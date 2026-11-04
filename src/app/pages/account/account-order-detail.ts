import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ContactSeller } from '../../components/account/contact-seller';
import { ShipmentTimeline, StatusBadge } from '../../components/account/order-status';
import { PayNow } from '../../components/account/pay-now';
import { Icon } from '../../components/icon/icon';
import { Modal } from '../../components/modal/modal';
import { MoneyPipe } from '../../pipes/money.pipe';
import { canCancel, orderStatus, OrdersService } from '../../services/orders.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';

const REASONS = ['Ordered by mistake', 'Found a better price', 'Delivery takes too long', 'Changed my mind', 'Other'];

@Component({
  selector: 'app-account-order-detail',
  imports: [PayNow, RouterLink, DatePipe, FormsModule, MoneyPipe, Icon, StatusBadge, ShipmentTimeline, ContactSeller, Modal],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-order-detail.html',
})
export class AccountOrderDetail {
  readonly id = input.required<string>();
  /** `?cancel=1` opens the cancellation dialog straight away. */
  readonly cancel = input<string>();

  private readonly orders = inject(OrdersService);
  private readonly sellers = inject(SellersService);
  private readonly ui = inject(UiService);

  protected readonly reasons = REASONS;
  protected readonly order = computed(() => this.orders.byId(this.id()));
  protected readonly status = computed(() => (this.order() ? orderStatus(this.order()!) : 'processing'));
  protected readonly cancellable = computed(() => !!this.order() && canCancel(this.order()!));
  protected readonly shipments = computed(() => {
    const o = this.order();
    if (!o) return [];
    return o.shipments.map((s) => ({ ...s, seller: this.sellers.byId(s.sellerId), lines: o.lines.filter((l) => l.sellerId === s.sellerId) }));
  });

  protected readonly confirming = signal(false);
  protected readonly reason = signal(REASONS[0]);
  protected readonly loaded = signal(false);

  constructor() {
    // Always show the latest state (payment confirmations and shipping updates happen server-side).
    effect(() => {
      const id = this.id();
      untracked(() => this.orders.load(id).finally(() => this.loaded.set(true)));
    });
    effect(() => {
      if (this.cancel() && this.cancellable()) untracked(() => this.confirming.set(true));
    });
  }

  protected async confirmCancel(): Promise<void> {
    const result = await this.orders.cancel(this.id(), this.reason());
    this.confirming.set(false);
    if (!result.ok) {
      this.ui.toast(result.error, { tone: 'error' });
      return;
    }
    const o = this.order()!;
    this.ui.toast(o.payment.status === 'refunded' ? `Order cancelled. GH₵${o.total.toLocaleString()} will be refunded to your ${o.payment.method === 'card' ? 'card' : 'Mobile Money wallet'}.` : 'Order cancelled.');
  }
}
