import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Order, OrdersService } from '../../services/orders.service';
import { UiService } from '../../services/ui.service';
import { Icon } from '../icon/icon';

/** Shown on unpaid Mobile Money / card orders: items are held until the payment window closes. */
@Component({
  selector: 'app-pay-now',
  imports: [Icon, MoneyPipe, DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let o = order();
    @if (o.canPay) {
      <div class="flex flex-col gap-3 rounded-2xl border p-4 text-sm sm:flex-row sm:items-center sm:justify-between" [class]="o.payment.status === 'failed' ? 'border-red-200 bg-red-50 text-red-900' : 'border-amber-200 bg-amber-50 text-amber-900'" role="status">
        <p class="flex items-start gap-2">
          <app-icon name="clock" class="mt-0.5 size-5 shrink-0" />
          <span>
            @if (o.payment.status === 'failed') {
              Your last payment attempt didn’t go through and no money was taken.
            } @else {
              We’re holding your items until you pay.
            }
            Complete payment of <strong>{{ o.total | money }}</strong> by <strong>{{ o.reservationExpiresAt | date: 'HH:mm' }}</strong> or the order will be released.
          </span>
        </p>
        <button type="button" (click)="pay()" [disabled]="busy()" class="btn-primary shrink-0 px-5 py-2.5">{{ busy() ? 'Opening…' : o.payment.method === 'card' ? 'Pay by card' : 'Pay with Mobile Money' }}</button>
      </div>
    }
  `,
})
export class PayNow {
  readonly order = input.required<Order>();
  private readonly orders = inject(OrdersService);
  private readonly ui = inject(UiService);
  protected readonly busy = signal(false);

  protected async pay(): Promise<void> {
    this.busy.set(true);
    const r = await this.orders.pay(this.order().id);
    if (!r.ok) {
      this.busy.set(false);
      this.ui.toast(r.error, { tone: 'error' });
      void this.orders.load(this.order().id);
      return;
    }
    // Card and Mobile Money details are entered on the provider's page, never ours.
    window.location.href = r.authorizationUrl;
  }
}
