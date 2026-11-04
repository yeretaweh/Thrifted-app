import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { SmartImg } from '../../components/smart-img/smart-img';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Address, AuthService } from '../../services/auth.service';
import { CartService, DeliveryOption } from '../../services/cart.service';
import { addBusinessDays, OrdersService, PaymentMethod } from '../../services/orders.service';

export const GHANA_REGIONS = [
  'Greater Accra', 'Ashanti', 'Central', 'Eastern', 'Western', 'Western North', 'Volta', 'Oti',
  'Northern', 'Savannah', 'North East', 'Upper East', 'Upper West', 'Bono', 'Bono East', 'Ahafo',
];
const EXPRESS_REGIONS = new Set(['Greater Accra', 'Ashanti']);
const PHONE = /^(?:\+233|0)[235]\d{8}$/;
const GPS = /^[A-Z]{2}-\d{3,4}-\d{4}$/;

const phone = (c: AbstractControl) => (PHONE.test(String(c.value ?? '').replace(/[\s-]/g, '')) ? null : { phone: true });

@Component({
  selector: 'app-checkout',
  imports: [ReactiveFormsModule, RouterLink, MoneyPipe, SmartImg, Icon],
  templateUrl: './checkout.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Checkout {
  protected readonly cart = inject(CartService);
  private readonly orders = inject(OrdersService);
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly fb = inject(FormBuilder);

  protected readonly regions = GHANA_REGIONS;
  protected readonly deliveryOptions = this.cart.deliveryOptions;
  protected readonly submitError = signal('');
  protected readonly placing = signal(false);
  /** One key per checkout attempt: a double click or network retry can't create a second order. */
  private idempotencyKey = crypto.randomUUID();
  protected readonly savedAddresses = computed(() => this.auth.user()?.addresses ?? []);
  protected readonly addressChoice = signal<string>(this.auth.user()?.addresses.find((a) => a.isDefault)?.id ?? 'new');
  protected readonly saveAddress = signal(true);
  protected readonly submitted = signal(false);

  protected readonly form = this.fb.nonNullable.group({
    email: [this.auth.user()?.email ?? '', [Validators.required, Validators.email]],
    fullName: [this.auth.user()?.name ?? '', [Validators.required, Validators.minLength(3)]],
    phone: ['', [Validators.required, phone]],
    region: ['Greater Accra', Validators.required],
    city: ['', Validators.required],
    street: ['', [Validators.required, Validators.minLength(5)]],
    gps: ['', Validators.pattern(GPS)],
    delivery: ['standard' as DeliveryOption['id'], Validators.required],
    payment: ['momo' as PaymentMethod, Validators.required],
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly payment = computed(() => this.value().payment ?? 'momo');
  protected readonly expressAvailable = computed(() => {
    const express = this.deliveryOptions().find((d) => d.id === 'express');
    return !!express && (!express.regions.length || express.regions.includes(this.value().region ?? ''));
  });
  protected readonly selectedOption = computed<DeliveryOption>(
    () => this.deliveryOptions().find((d) => d.id === this.value().delivery) ?? this.deliveryOptions()[0] ?? { id: 'standard', label: 'Standard delivery', detail: '', price: 0, days: [2, 4], regions: [] },
  );
  protected readonly afterDiscount = computed(() => this.cart.subtotal() - this.cart.discount());
  protected readonly shipping = computed(() => this.cart.deliveryPrice(this.selectedOption(), this.afterDiscount()));
  protected readonly total = computed(() => this.afterDiscount() + this.shipping());
  protected readonly eta = computed(() => {
    const o = this.selectedOption();
    const fmt = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const now = new Date();
    return o.days[0] === o.days[1] ? fmt(addBusinessDays(now, o.days[0])) : `${fmt(addBusinessDays(now, o.days[0]))} – ${fmt(addBusinessDays(now, o.days[1]))}`;
  });

  constructor() {
    const preset = this.savedAddresses().find((a) => a.id === this.addressChoice());
    if (preset) this.fillAddress(preset);
    // Checkout requires a buyer account; confirmations go to its email.
    this.form.controls.email.disable();
    // Express isn't offered outside Greater Accra & Ashanti.
    effect(() => {
      if (!this.expressAvailable() && this.form.controls.delivery.value === 'express') this.form.controls.delivery.setValue('standard');
    });
  }

  protected chooseAddress(id: string): void {
    this.addressChoice.set(id);
    const a = this.savedAddresses().find((x) => x.id === id);
    if (a) this.fillAddress(a);
    else this.form.patchValue({ fullName: this.auth.user()?.name ?? '', phone: this.auth.user()?.phone ?? '', region: 'Greater Accra', city: '', street: '', gps: '' });
  }

  private fillAddress(a: Address): void {
    this.form.patchValue({ fullName: a.fullName, phone: a.phone, region: a.region, city: a.city, street: a.street, gps: a.gps ?? '' });
  }

  protected priceFor(o: DeliveryOption): number {
    return this.cart.deliveryPrice(o, this.afterDiscount());
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted());
  }

  protected async placeOrder(): Promise<void> {
    this.submitted.set(true);
    this.submitError.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.submitError.set('Please check the highlighted fields.');
      queueMicrotask(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (this.placing()) return;
    const v = this.form.getRawValue();
    const saved = this.savedAddresses().find((a) => a.id === this.addressChoice());
    this.placing.set(true);
    const result = await this.orders.place({
      addressId: saved?.id,
      address: saved ? undefined : { label: this.savedAddresses().length ? 'Saved address' : 'Home', fullName: v.fullName.trim(), phone: v.phone.replace(/[\s-]/g, ''), region: v.region, city: v.city.trim(), street: v.street.trim(), gps: v.gps.trim().toUpperCase() || undefined },
      saveAddress: !saved && this.saveAddress(),
      deliveryId: v.delivery,
      paymentMethod: v.payment,
      idempotencyKey: this.idempotencyKey,
      // The server recomputes everything; if its total differs from what's shown here, it stops instead of charging a surprise amount.
      expectedTotal: Math.round(this.total() * 100) / 100,
    });
    if (!result.ok) {
      this.placing.set(false);
      this.submitError.set(result.error);
      if (result.code === 'PRICE_CHANGED' || result.code === 'INSUFFICIENT_STOCK' || result.code === 'ITEM_UNAVAILABLE') {
        this.idempotencyKey = crypto.randomUUID();
        await this.cart.refresh();
      }
      return;
    }
    void this.cart.refresh();
    if (!saved && this.saveAddress()) void this.auth.reloadMe();
    if (result.payment) {
      // Card and Mobile Money details are entered on the provider's hosted page, never in our app.
      window.location.href = result.payment.authorizationUrl;
      return;
    }
    this.placing.set(false);
    if (result.paymentError) this.submitError.set(result.paymentError);
    this.router.navigate(['/orders', result.order.id]);
  }
}
