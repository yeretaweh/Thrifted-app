import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { GHANA_REGIONS } from '../../pages/checkout/checkout';
import { phoneValidator, strongPassword } from '../../pages/auth/register';
import { Address, AuthService, NotificationPrefs, Preferences } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';
import { Icon } from '../icon/icon';
import { ThemePicker } from './theme-picker';

const NOTIFICATION_ROWS: { key: keyof NotificationPrefs; label: string; hint: string; buyerOnly?: boolean }[] = [
  { key: 'messages', label: 'New messages', hint: 'When a buyer or seller replies to you' },
  { key: 'orderUpdates', label: 'Order updates', hint: 'Dispatch, delivery and cancellation updates' },
  { key: 'priceDrops', label: 'Wishlist price drops', hint: 'When a saved item gets cheaper', buyerOnly: true },
  { key: 'promotions', label: 'Offers & new drops', hint: 'Occasional promotions and curated edits' },
];

@Component({
  selector: 'app-account-settings',
  imports: [ReactiveFormsModule, FormsModule, Icon, ThemePicker],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-settings.html',
})
export class AccountSettings {
  protected readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly fb = inject(FormBuilder);

  protected readonly regions = GHANA_REGIONS;
  protected readonly isBuyer = computed(() => this.auth.role() === 'buyer');
  protected readonly notificationRows = computed(() => NOTIFICATION_ROWS.filter((r) => !r.buyerOnly || this.isBuyer()));

  // Password
  protected readonly passwordForm = this.fb.nonNullable.group({
    current: ['', Validators.required],
    next: ['', [Validators.required, strongPassword]],
    confirm: ['', Validators.required],
  });
  protected readonly passwordError = signal('');
  protected readonly savingPassword = signal(false);

  // Addresses
  protected readonly editingAddress = signal<string | 'new' | null>(null);
  protected readonly addressForm = this.fb.nonNullable.group({
    label: ['Home', Validators.required],
    fullName: ['', [Validators.required, Validators.minLength(3)]],
    phone: ['', [Validators.required, phoneValidator]],
    region: ['Greater Accra', Validators.required],
    city: ['', Validators.required],
    street: ['', [Validators.required, Validators.minLength(5)]],
    gps: ['', Validators.pattern(/^[A-Z]{2}-\d{3,4}-\d{4}$/)],
    isDefault: [false],
  });

  protected async changePassword(): Promise<void> {
    const v = this.passwordForm.getRawValue();
    if (this.passwordForm.invalid || v.next !== v.confirm) {
      this.passwordForm.markAllAsTouched();
      this.passwordError.set(v.next !== v.confirm ? 'New passwords don’t match.' : 'Please complete all fields — new passwords need 8+ characters with a letter and a number.');
      return;
    }
    this.savingPassword.set(true);
    const result = await this.auth.changePassword(v.current, v.next);
    this.savingPassword.set(false);
    if (!result.ok) {
      this.passwordError.set(result.error);
      return;
    }
    this.passwordError.set('');
    this.passwordForm.reset();
    this.ui.toast('Password changed. Other devices have been signed out.');
  }

  protected async togglePref(key: keyof NotificationPrefs): Promise<void> {
    const prefs = this.auth.user()!.notifications;
    const r = await this.auth.updateNotifications({ ...prefs, [key]: !prefs[key] });
    if (!r.ok) this.ui.toast(r.error, { tone: 'error' });
  }

  protected async setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]): Promise<void> {
    const r = await this.auth.updatePreferences({ ...this.auth.user()!.preferences, [key]: value });
    this.ui.toast(r.ok ? 'Preference saved' : r.error, { tone: r.ok ? 'info' : 'error' });
  }

  protected editAddress(a?: Address): void {
    const u = this.auth.user()!;
    this.addressForm.reset(
      a
        ? { label: a.label, fullName: a.fullName, phone: a.phone, region: a.region, city: a.city, street: a.street, gps: a.gps ?? '', isDefault: a.isDefault }
        : { label: u.addresses.length ? 'Work' : 'Home', fullName: u.name, phone: u.phone, region: 'Greater Accra', city: '', street: '', gps: '', isDefault: !u.addresses.length },
    );
    this.editingAddress.set(a?.id ?? 'new');
  }

  protected async saveAddress(): Promise<void> {
    if (this.addressForm.invalid) {
      this.addressForm.markAllAsTouched();
      return;
    }
    const id = this.editingAddress();
    const v = this.addressForm.getRawValue();
    const r = await this.auth.saveAddress({ ...v, gps: v.gps || undefined, id: id && id !== 'new' ? id : undefined });
    if (!r.ok) {
      this.ui.toast(r.error, { tone: 'error' });
      return;
    }
    this.editingAddress.set(null);
    this.ui.toast('Address saved');
  }

  protected async deleteAddress(a: Address): Promise<void> {
    if (!confirm(`Delete the address "${a.label}"?`)) return;
    const r = await this.auth.deleteAddress(a.id);
    this.ui.toast(r.ok ? 'Address deleted' : r.error, { tone: r.ok ? 'info' : 'error' });
  }

  protected async setDefault(a: Address): Promise<void> {
    const r = await this.auth.setDefaultAddress(a.id);
    if (!r.ok) this.ui.toast(r.error, { tone: 'error' });
  }

  protected invalid(name: keyof typeof this.addressForm.controls): boolean {
    const c = this.addressForm.controls[name];
    return c.touched && c.invalid;
  }
}
