import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { photoUrl } from '../../data/images';
import { AuthService, Role } from '../../services/auth.service';
import { HOME_FOR } from '../../services/auth.guard';
import { UiService } from '../../services/ui.service';
import { safeReturnUrl } from './login';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  return group.get('password')?.value === group.get('confirm')?.value ? null : { mismatch: true };
}

/** At least 8 characters with a letter and a number. */
export function strongPassword(control: AbstractControl): ValidationErrors | null {
  const v = String(control.value ?? '');
  return v.length >= 8 && /[a-z]/i.test(v) && /\d/.test(v) ? null : { weak: true };
}

const PHONE = /^(?:\+233|0)[235]\d{8}$/;
export const phoneValidator = (c: AbstractControl) => (!c.value || PHONE.test(String(c.value).replace(/[\s-]/g, '')) ? null : { phone: true });

/** Administrator accounts are never self-registered. */
type SignupRole = Exclude<Role, 'admin'>;

@Component({
  selector: 'app-register',
  imports: [ReactiveFormsModule, RouterLink, Icon],
  templateUrl: './register.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Register {
  readonly returnUrl = input<string>();
  readonly as = input<string>();

  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ui = inject(UiService);

  protected readonly image = photoUrl('flatlayWomen', { w: 1000, h: 1300 });
  protected readonly sellerImage = photoUrl('rackWhite', { w: 1000, h: 1300 });
  protected readonly loading = signal(false);
  protected readonly error = signal('');

  protected readonly form = this.fb.nonNullable.group(
    {
      role: ['buyer' as SignupRole],
      name: ['', [Validators.required, Validators.minLength(2)]],
      email: ['', [Validators.required, Validators.email]],
      phone: ['', phoneValidator],
      password: ['', [Validators.required, strongPassword]],
      confirm: ['', [Validators.required]],
      shopName: [''],
      shopLocation: [''],
      shopFocus: ['fashion' as 'fashion' | 'tech'],
      shopSpecialty: [''],
      terms: [false, Validators.requiredTrue],
    },
    { validators: passwordsMatch },
  );

  protected readonly role = toSignal(this.form.controls.role.valueChanges, { initialValue: 'buyer' as SignupRole });

  constructor() {
    queueMicrotask(() => this.as() === 'seller' && this.setRole('seller'));
  }

  protected setRole(role: SignupRole): void {
    this.form.controls.role.setValue(role);
    const required = role === 'seller' ? [Validators.required, Validators.minLength(3)] : [];
    for (const c of [this.form.controls.shopName, this.form.controls.shopLocation, this.form.controls.shopSpecialty]) {
      c.setValidators(required);
      c.updateValueAndValidity();
    }
  }

  protected invalid(name: keyof typeof this.form.controls): boolean {
    const c = this.form.controls[name];
    return c.touched && c.invalid;
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const v = this.form.getRawValue();
    try {
      const result = await this.auth.register({
        name: v.name,
        email: v.email,
        password: v.password,
        phone: v.phone,
        role: v.role,
        shop: v.role === 'seller' ? { name: v.shopName, location: v.shopLocation, specialty: v.shopSpecialty, focus: v.shopFocus } : undefined,
      });
      if (!result.ok) {
        this.error.set(result.error);
        return;
      }
      this.ui.toast(
        `${v.role === 'seller' ? 'Your shop is live! Welcome to Seller Hub.' : `Welcome to Taweh, ${result.user.name.split(' ')[0]}!`} We’ve emailed a link to confirm ${result.user.email}.`,
      );
      this.router.navigateByUrl((v.role === 'buyer' && safeReturnUrl(this.returnUrl())) || HOME_FOR[v.role]);
    } catch {
      this.error.set('Unable to create your account right now. Please try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
