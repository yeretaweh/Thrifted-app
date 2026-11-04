import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { AuthService } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';
import { strongPassword } from './register';

/**
 * Two-step reset: the API emails a 6-digit code (15 minutes, 5 attempts), then
 * the shopper enters it with a new password. In development, when the API has
 * no mail server and EXPOSE_DEV_EMAIL_PREVIEW is on, the code is previewed here.
 */
@Component({
  selector: 'app-password-reset',
  imports: [ReactiveFormsModule, RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page flex min-h-[70vh] items-center justify-center py-12">
      <div class="w-full max-w-md">
        <a routerLink="/login" class="inline-flex items-center gap-1.5 text-sm text-neutral-600 hover:text-ink"><app-icon name="chevron-left" class="size-4" /> Back to sign in</a>
        @if (step() === 'request') {
          <h1 class="heading-display mt-4 text-5xl">Reset password</h1>
          <p class="mt-2 text-neutral-600">Enter the email on your account and we'll send you a 6-digit code.</p>
          <form [formGroup]="requestForm" (ngSubmit)="request()" class="mt-8 space-y-5" novalidate>
            <label class="block">
              <span class="label">Email address</span>
              <input formControlName="email" type="email" autocomplete="email" class="input" [class.input-error]="requestForm.controls.email.touched && requestForm.controls.email.invalid" />
            </label>
            <button type="submit" class="btn-primary w-full py-3.5" [disabled]="busy()">Send reset code</button>
          </form>
        } @else {
          <h1 class="heading-display mt-4 text-5xl">Check your email</h1>
          <p class="mt-2 text-neutral-600">If an account exists for <strong class="text-ink">{{ sentTo() }}</strong>, we've sent a code that expires in 15 minutes.</p>
          @if (preview(); as code) {
            <div class="mt-5 rounded-2xl border border-dashed border-brand-200 bg-brand-50 p-4 text-sm">
              <p class="flex items-center gap-2 font-semibold text-brand-700"><app-icon name="info" class="size-4" /> Development email preview</p>
              <p class="mt-1 text-neutral-700">The API isn't connected to a mail server, so here's the email it would send: your Taweh reset code is <strong class="font-mono text-base tracking-widest text-ink">{{ code }}</strong>.</p>
            </div>
          }
          <form [formGroup]="resetForm" (ngSubmit)="reset()" class="mt-6 space-y-5" novalidate>
            <label class="block">
              <span class="label">6-digit code</span>
              <input formControlName="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="input font-mono tracking-[0.4em]" [class.input-error]="resetForm.controls.code.touched && resetForm.controls.code.invalid" placeholder="000000" />
            </label>
            <label class="block">
              <span class="label">New password</span>
              <input formControlName="password" type="password" autocomplete="new-password" class="input" [class.input-error]="resetForm.controls.password.touched && resetForm.controls.password.invalid" />
              <span class="mt-1 block text-xs text-neutral-500">At least 8 characters with a letter and a number.</span>
            </label>
            @if (error()) {
              <p class="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{{ error() }}</p>
            }
            <button type="submit" class="btn-primary w-full py-3.5" [disabled]="busy()">Set new password</button>
            <button type="button" (click)="step.set('request')" class="w-full text-sm font-medium text-neutral-600 underline underline-offset-4">Use a different email or resend</button>
          </form>
        }
      </div>
    </section>
  `,
})
export class PasswordReset {
  readonly email = input<string>();
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly ui = inject(UiService);

  protected readonly step = signal<'request' | 'reset'>('request');
  protected readonly sentTo = signal('');
  protected readonly preview = signal<string | null>(null);
  protected readonly error = signal('');
  protected readonly busy = signal(false);

  protected readonly requestForm = this.fb.nonNullable.group({ email: ['', [Validators.required, Validators.email]] });
  protected readonly resetForm = this.fb.nonNullable.group({
    code: ['', [Validators.required, Validators.pattern(/^\d{6}$/)]],
    password: ['', [Validators.required, strongPassword]],
  });

  constructor() {
    queueMicrotask(() => this.email() && this.requestForm.patchValue({ email: this.email() }));
  }

  protected async request(): Promise<void> {
    if (this.requestForm.invalid) {
      this.requestForm.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    const email = this.requestForm.getRawValue().email;
    const result = await this.auth.requestPasswordReset(email);
    this.busy.set(false);
    if (result.error) {
      this.error.set(result.error);
      return;
    }
    this.sentTo.set(email);
    this.preview.set(result.code ?? null);
    this.error.set('');
    this.resetForm.reset();
    this.step.set('reset');
  }

  protected async reset(): Promise<void> {
    if (this.resetForm.invalid) {
      this.resetForm.markAllAsTouched();
      return;
    }
    this.busy.set(true);
    const { code, password } = this.resetForm.getRawValue();
    const result = await this.auth.resetPassword(this.sentTo(), code, password);
    this.busy.set(false);
    if (!result.ok) {
      this.error.set(result.error);
      return;
    }
    this.ui.toast('Password updated. Please sign in with your new password.');
    this.router.navigate(['/login']);
  }
}
