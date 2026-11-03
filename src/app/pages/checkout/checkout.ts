import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { SmartImg } from '../../components/smart-img/smart-img';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Address, AuthService } from '../../services/auth.service';
import { CartService, DELIVERY_OPTIONS, DeliveryOption } from '../../services/cart.service';
import { addBusinessDays, deliveryPrice, OrdersService, PaymentMethod } from '../../services/orders.service';

export const GHANA_REGIONS = [
  'Greater Accra', 'Ashanti', 'Central', 'Eastern', 'Western', 'Western North', 'Volta', 'Oti',
  'Northern', 'Savannah', 'North East', 'Upper East', 'Upper West', 'Bono', 'Bono East', 'Ahafo',
];
const EXPRESS_REGIONS = new Set(['Greater Accra', 'Ashanti']);
const PHONE = /^(?:\+233|0)[235]\d{8}$/;
const GPS = /^[A-Z]{2}-\d{3,4}-\d{4}$/;

function luhn(control: AbstractControl): ValidationErrors | null {
  const digits = String(control.value ?? '').replace(/\s+/g, '');
  if (!/^\d{13,19}$/.test(digits)) return { card: true };
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) d = d * 2 > 9 ? d * 2 - 9 : d * 2;
    sum += d;
  }
  return sum % 10 === 0 ? null : { card: true };
}

function expiry(control: AbstractControl): ValidationErrors | null {
  const m = /^(0[1-9]|1[0-2])\s*\/\s*(\d{2})$/.exec(String(control.value ?? ''));
  if (!m) return { expiry: true };
  const end = new Date(2000 + Number(m[2]), Number(m[1]), 1);
  return end > new Date() ? null : { expired: true };
}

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
  protected readonly deliveryOptions = DELIVERY_OPTIONS;
  protected readonly submitError = signal('');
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
    momoNetwork: ['MTN MoMo'],
    momoNumber: [''],
    cardName: [''],
    cardNumber: [''],
    cardExpiry: [''],
    cardCvc: [''],
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  protected readonly payment = computed(() => this.value().payment ?? 'momo');
  protected readonly expressAvailable = computed(() => EXPRESS_REGIONS.has(this.value().region ?? ''));
  protected readonly selectedOption = computed(() => DELIVERY_OPTIONS.find((d) => d.id === this.value().delivery) ?? DELIVERY_OPTIONS[0]);
  protected readonly afterDiscount = computed(() => this.cart.subtotal() - this.cart.discount());
  protected readonly shipping = computed(() => deliveryPrice(this.selectedOption(), this.afterDiscount()));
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
    // Orders from signed-in buyers always go to their account email.
    if (this.auth.user()) this.form.controls.email.disable();
    // Payment fields are only required for the chosen method.
    effect(() => {
      const method = this.payment();
      const set = (name: keyof typeof this.form.controls, validators: Parameters<AbstractControl['setValidators']>[0]) => {
        const c = this.form.controls[name];
        c.setValidators(validators);
        c.updateValueAndValidity({ emitEvent: false });
      };
      set('momoNumber', method === 'momo' ? [Validators.required, phone] : null);
      set('cardName', method === 'card' ? [Validators.required, Validators.minLength(3)] : null);
      set('cardNumber', method === 'card' ? [Validators.required, luhn] : null);
      set('cardExpiry', method === 'card' ? [Validators.required, expiry] : null);
      set('cardCvc', method === 'card' ? [Validators.required, Validators.pattern(/^\d{3,4}$/)] : null);
    });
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
    return deliveryPrice(o, this.afterDiscount());
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.invalid && (c.touched || this.submitted());
  }

  protected formatCard(e: Event): void {
    const input = e.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 19);
    this.form.controls.cardNumber.setValue(digits.replace(/(\d{4})(?=\d)/g, '$1 '));
  }

  protected formatExpiry(e: Event): void {
    const input = e.target as HTMLInputElement;
    const digits = input.value.replace(/\D/g, '').slice(0, 4);
    this.form.controls.cardExpiry.setValue(digits.length > 2 ? `${digits.slice(0, 2)}/${digits.slice(2)}` : digits);
  }

  protected placeOrder(): void {
    this.submitted.set(true);
    this.submitError.set('');
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.submitError.set('Please check the highlighted fields.');
      queueMicrotask(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    const v = this.form.getRawValue();
    const summary =
      v.payment === 'momo'
        ? `${v.momoNetwork} ••••${v.momoNumber.replace(/\D/g, '').slice(-4)}`
        : v.payment === 'card'
          ? `Card ••••${v.cardNumber.replace(/\D/g, '').slice(-4)}`
          : 'Cash on delivery';

    const result = this.orders.place({
      email: v.email,
      address: { fullName: v.fullName.trim(), phone: v.phone.trim(), region: v.region, city: v.city.trim(), street: v.street.trim(), gps: v.gps || undefined },
      deliveryId: v.delivery,
      payment: { method: v.payment, summary },
    });
    if (!result.ok) {
      this.submitError.set(result.error);
      return;
    }
    if (this.auth.user() && this.addressChoice() === 'new' && this.saveAddress()) {
      this.auth.saveAddress({ label: this.savedAddresses().length ? 'Saved address' : 'Home', ...result.order.address, isDefault: !this.savedAddresses().length });
    }
    this.router.navigate(['/orders', result.order.id]);
  }
}
