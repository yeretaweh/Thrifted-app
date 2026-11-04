import { ChangeDetectionStrategy, Component, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { AuthService } from '../../services/auth.service';
import { HOME_FOR } from '../../services/auth.guard';

/** Landing page for the link in the confirmation email (`/verify-email?token=…`). */
@Component({
  selector: 'app-verify-email',
  imports: [RouterLink, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page max-w-md py-20 text-center">
      @switch (state()) {
        @case ('working') {
          <p class="text-neutral-600" aria-busy="true">Confirming your email…</p>
        }
        @case ('done') {
          <span class="mx-auto flex size-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"><app-icon name="check" class="size-8" /></span>
          <h1 class="heading-display mt-6 text-4xl">Email confirmed</h1>
          <p class="mt-3 text-neutral-600">Thanks — your account is fully set up.</p>
          <a [routerLink]="home()" class="btn-primary mt-6">Continue</a>
        }
        @case ('failed') {
          <span class="mx-auto flex size-16 items-center justify-center rounded-full bg-red-100 text-red-700"><app-icon name="x" class="size-8" /></span>
          <h1 class="heading-display mt-6 text-4xl">Link not valid</h1>
          <p class="mt-3 text-neutral-600">{{ error() }}</p>
          @if (auth.isLoggedIn()) {
            <button type="button" (click)="resend()" class="btn-primary mt-6" [disabled]="sent()">{{ sent() ? 'Sent — check your inbox' : 'Send a new link' }}</button>
          } @else {
            <a routerLink="/login" [queryParams]="{ returnUrl: '/account/settings' }" class="btn-primary mt-6">Sign in to send a new link</a>
          }
        }
      }
    </section>
  `,
})
export class VerifyEmail {
  readonly token = input<string>();
  protected readonly auth = inject(AuthService);
  protected readonly state = signal<'working' | 'done' | 'failed'>('working');
  protected readonly error = signal('');
  protected readonly sent = signal(false);

  constructor() {
    effect(() => {
      const token = this.token();
      untracked(async () => {
        if (!token) {
          this.state.set('failed');
          this.error.set('This link is incomplete. Open the link from your email again.');
          return;
        }
        const r = await this.auth.verifyEmail(token);
        this.state.set(r.ok ? 'done' : 'failed');
        if (!r.ok) this.error.set(r.error);
      });
    });
  }

  protected home(): string {
    const role = this.auth.role();
    return role ? HOME_FOR[role] : '/';
  }

  protected async resend(): Promise<void> {
    const r = await this.auth.resendVerification();
    this.sent.set(r.ok);
    if (!r.ok) this.error.set(r.error ?? 'Could not send a new link.');
  }
}
