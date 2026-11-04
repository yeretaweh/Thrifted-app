import { ChangeDetectionStrategy, Component, inject, input, signal, isDevMode } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { photoUrl } from '../../data/images';
import { AuthService, DEMO_ADMIN, DEMO_BUYER, DEMO_PASSWORD, demoSellerEmail } from '../../services/auth.service';
import { HOME_FOR } from '../../services/auth.guard';
import { UiService } from '../../services/ui.service';

/** Only allow in-app redirects so returnUrl can't send people off-site. */
export function safeReturnUrl(url?: string): string | null {
  return url && url.startsWith('/') && !url.startsWith('//') ? url : null;
}

@Component({
  selector: 'app-login',
  imports: [ReactiveFormsModule, RouterLink, Icon],
  templateUrl: './login.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Login {
  readonly returnUrl = input<string>();

  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ui = inject(UiService);

  protected readonly image = photoUrl('boutiqueRack', { w: 1000, h: 1300 });
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly showPassword = signal(false);
  /** Demo accounts only exist when the API was seeded with demo data, so hide them in production builds. */
  protected readonly showDemos = isDevMode();
  protected readonly demos = [
    { label: 'Buyer', email: DEMO_BUYER.email, password: DEMO_PASSWORD.buyer, note: 'Saved address, ready to shop' },
    { label: 'Seller · Sole Revival', email: demoSellerEmail('sole-revival'), password: DEMO_PASSWORD.seller, note: 'Sneakers shop' },
    { label: 'Seller · Circle Tech Hub', email: demoSellerEmail('circle-tech-hub'), password: DEMO_PASSWORD.seller, note: 'Phones & laptops shop' },
    { label: 'Admin', email: DEMO_ADMIN.email, password: DEMO_PASSWORD.admin, note: 'Moderation & transactions' },
  ];

  protected readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
    remember: [true],
  });

  protected useDemo(d: { email: string; password: string }): void {
    this.form.patchValue({ email: d.email, password: d.password });
    this.error.set('');
  }

  protected async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.loading.set(true);
    this.error.set('');
    const { email, password, remember } = this.form.getRawValue();
    try {
      const result = await this.auth.login(email, password, remember);
      if (!result.ok) {
        this.error.set(result.error);
        return;
      }
      this.ui.toast(`Welcome back, ${result.user.name.split(' ')[0]}!`);
      this.router.navigateByUrl(safeReturnUrl(this.returnUrl()) ?? HOME_FOR[result.user.role]);
    } catch {
      this.error.set('Unable to sign in right now. Please try again.');
    } finally {
      this.loading.set(false);
    }
  }
}
