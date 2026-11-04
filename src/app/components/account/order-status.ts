import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { PaymentMethod, paymentLabel, PaymentStatus, Shipment, SHIPMENT_LABELS, SHIPMENT_STEPS, ShipmentStatus } from '../../services/orders.service';
import { Icon } from '../icon/icon';

const STATUS_STYLE: Record<ShipmentStatus, string> = {
  processing: 'bg-amber-50 text-amber-800 ring-amber-200',
  shipped: 'bg-sky-50 text-sky-800 ring-sky-200',
  'out-for-delivery': 'bg-teal-50 text-teal-800 ring-teal-200',
  delivered: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  cancelled: 'bg-neutral-100 text-neutral-600 ring-neutral-200',
};

const PAYMENT_STYLE: Record<PaymentStatus, string> = {
  paid: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  pending: 'bg-amber-50 text-amber-800 ring-amber-200',
  failed: 'bg-red-50 text-red-800 ring-red-200',
  refunded: 'bg-sky-50 text-sky-800 ring-sky-200',
  voided: 'bg-neutral-100 text-neutral-600 ring-neutral-200',
};

@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap ring-1 ring-inset" [class]="style()">{{ label() }}</span>`,
})
export class StatusBadge {
  readonly status = input<ShipmentStatus>();
  readonly payment = input<PaymentStatus>();
  /** Cash on delivery shows "Pay on delivery" rather than "Awaiting payment". */
  readonly method = input<PaymentMethod>();
  protected readonly label = computed(() => (this.payment() ? paymentLabel({ status: this.payment()!, method: this.method() ?? 'momo' }) : SHIPMENT_LABELS[this.status()!]));
  protected readonly style = computed(() => (this.payment() ? PAYMENT_STYLE[this.payment()!] : STATUS_STYLE[this.status()!]));
}

/** Delivery progress bar plus the event history for one shipment. */
@Component({
  selector: 'app-shipment-timeline',
  imports: [DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let s = shipment();
    @if (s.status !== 'cancelled') {
      <ol class="flex items-start" aria-label="Delivery progress">
        @for (step of steps; track step; let i = $index) {
          <li class="relative flex flex-1 flex-col items-center text-center">
            @if (i > 0) {
              <span class="absolute top-4 right-1/2 h-0.5 w-full transition-colors" [class]="i <= stepIndex() ? 'bg-ink' : 'bg-neutral-200'" aria-hidden="true"></span>
            }
            <span class="relative flex size-8 items-center justify-center rounded-full text-xs font-bold transition" [class]="i <= stepIndex() ? 'bg-ink text-white' : 'bg-neutral-100 text-neutral-400'">
              @if (i < stepIndex() || (i === stepIndex() && s.status === 'delivered')) {
                <app-icon name="check" class="size-4" [strokeWidth]="2.4" />
              } @else {
                {{ i + 1 }}
              }
            </span>
            <span class="mt-1.5 block px-1 text-[11px] leading-tight sm:text-xs" [class]="i <= stepIndex() ? 'font-semibold' : 'text-neutral-500'">{{ pickup() && step === 'out-for-delivery' ? 'Ready to collect' : labels[step] }}</span>
          </li>
        }
      </ol>
    }
    <ul class="mt-4 space-y-3 border-l border-neutral-200 pl-5">
      @for (e of events(); track e.at + e.status) {
        <li class="relative text-sm">
          <span class="absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-white" [class]="$first ? 'bg-ink' : 'bg-neutral-300'"></span>
          <p class="font-medium">{{ labels[e.status] }} <span class="ml-1 text-xs font-normal text-neutral-500">{{ e.at | date: 'EEE d MMM, HH:mm' }}</span></p>
          <p class="text-neutral-600">{{ e.note }}</p>
        </li>
      }
    </ul>
    @if (s.trackingNumber) {
      <p class="mt-3 text-xs text-neutral-500">Courier tracking number: <span class="font-mono font-semibold text-ink">{{ s.trackingNumber }}</span></p>
    }
  `,
})
export class ShipmentTimeline {
  readonly shipment = input.required<Shipment>();
  readonly pickup = input(false);
  protected readonly steps = SHIPMENT_STEPS;
  protected readonly labels = SHIPMENT_LABELS;
  protected readonly stepIndex = computed(() => SHIPMENT_STEPS.indexOf(this.shipment().status));
  protected readonly events = computed(() => [...this.shipment().events].reverse());
}
