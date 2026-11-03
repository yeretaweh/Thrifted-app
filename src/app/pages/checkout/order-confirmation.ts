import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { ProductRail } from '../../components/product-rail/product-rail';
import { SellersService } from '../../services/sellers.service';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { OrdersService, PAYMENT_LABELS, PaymentStatus } from '../../services/orders.service';
import { RecommendationService } from '../../services/recommendation.service';

@Component({
  selector: 'app-order-confirmation',
  imports: [RouterLink, DatePipe, MoneyPipe, Icon, ProductRail],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (order(); as o) {
      <section class="container-page max-w-4xl pt-12">
        <div class="text-center">
          <span class="animate-scale-in mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><app-icon name="check" class="size-8" [strokeWidth]="2.2" /></span>
          <h1 class="heading-display mt-6 text-5xl">Thank you for your order!</h1>
          <p class="mt-3 text-neutral-600">Order <strong class="text-ink">{{ o.id }}</strong> is confirmed. A summary has been sent to <strong class="text-ink">{{ o.email }}</strong>.</p>
        </div>

        <div class="mt-10 grid gap-4 sm:grid-cols-3">
          <div class="rounded-2xl bg-paper p-5">
            <p class="eyebrow">Estimated delivery</p>
            <p class="mt-2 font-semibold">{{ o.delivery.etaFrom | date: 'EEE d MMM' }}@if (o.delivery.etaFrom !== o.delivery.etaTo) { – {{ o.delivery.etaTo | date: 'EEE d MMM' }}}</p>
            <p class="text-sm text-neutral-600">{{ o.delivery.label }}</p>
          </div>
          <div class="rounded-2xl bg-paper p-5">
            <p class="eyebrow">Delivering to</p>
            <p class="mt-2 font-semibold">{{ o.address.fullName }}</p>
            <p class="text-sm text-neutral-600">{{ o.address.street }}, {{ o.address.city }}, {{ o.address.region }}</p>
          </div>
          <div class="rounded-2xl bg-paper p-5">
            <p class="eyebrow">Payment</p>
            <p class="mt-2 font-semibold">{{ o.payment.summary }}</p>
            <p class="text-sm text-neutral-600">{{ paymentLabel(o.payment.status) }} · {{ o.total | money }}</p>
          </div>
        </div>

        <div class="mt-8 rounded-2xl border border-neutral-200">
          <ul class="divide-y divide-neutral-100">
            @for (l of o.lines; track l.productId + l.size + l.color) {
              <li class="flex items-center gap-4 p-4">
                <img [src]="l.image" [alt]="l.title" class="h-20 w-16 rounded-lg object-cover" />
                <div class="min-w-0 flex-1 text-sm">
                  <a [routerLink]="['/products', l.productId]" class="font-medium hover:underline">{{ l.title }}</a>
                  <p class="text-xs text-neutral-500">{{ l.brand }} · {{ l.optionLabel }} {{ l.size }} · {{ l.color }} · Qty {{ l.qty }}</p>
                  <p class="text-xs text-neutral-500">Ships from {{ sellerName(l.sellerId) }}</p>
                </div>
                <p class="text-sm font-semibold">{{ l.price * l.qty | money }}</p>
              </li>
            }
          </ul>
          <dl class="space-y-2 border-t border-neutral-200 p-5 text-sm">
            <div class="flex justify-between"><dt class="text-neutral-600">Subtotal</dt><dd>{{ o.subtotal | money }}</dd></div>
            @if (o.discount) {
              <div class="flex justify-between text-emerald-700"><dt>Promo ({{ o.promo }})</dt><dd>-{{ o.discount | money }}</dd></div>
            }
            <div class="flex justify-between"><dt class="text-neutral-600">Delivery</dt><dd>{{ o.delivery.price ? (o.delivery.price | money) : 'Free' }}</dd></div>
            <div class="flex justify-between pt-2 text-base font-semibold"><dt>Total</dt><dd>{{ o.total | money }}</dd></div>
          </dl>
        </div>

        <div class="mt-8 flex flex-wrap justify-center gap-3">
          <a routerLink="/" class="btn-primary">Continue shopping</a>
          @if (auth.isLoggedIn()) {
            <a [routerLink]="['/account/orders', o.id]" class="btn-outline">Track this order</a>
          } @else {
            <a routerLink="/register" class="btn-outline">Create an account to track orders</a>
          }
        </div>
      </section>
      <div class="container-page mt-20">
        <app-product-rail title="Complete your style" eyebrow="You might also like" [products]="recommended()" />
      </div>
    } @else {
      <section class="container-page py-24 text-center">
        <h1 class="heading-display text-4xl">We couldn't find that order</h1>
        <p class="mt-3 text-neutral-600">You may need to sign in to the account that placed it.</p>
        <a routerLink="/account/orders" class="btn-primary mt-6">My orders</a>
      </section>
    }
  `,
})
export class OrderConfirmation {
  readonly id = input.required<string>();
  private readonly orders = inject(OrdersService);
  private readonly reco = inject(RecommendationService);
  protected readonly auth = inject(AuthService);
  private readonly sellersSvc = inject(SellersService);

  protected readonly order = computed(() => this.orders.byId(this.id()));
  protected readonly recommended = computed(() => this.reco.recommend(10).items);

  protected paymentLabel(s: PaymentStatus): string {
    return PAYMENT_LABELS[s];
  }

  protected sellerName(id: string): string {
    return this.sellersSvc.byId(id)?.name ?? 'our seller';
  }
}
