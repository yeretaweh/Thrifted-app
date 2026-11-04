import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { phoneValidator } from '../../pages/auth/register';
import { AuthService } from '../../services/auth.service';
import { UiService } from '../../services/ui.service';
import { processImage } from '../../utils/image';
import { Avatar } from '../avatar/avatar';
import { Icon } from '../icon/icon';

@Component({
  selector: 'app-profile-editor',
  imports: [ReactiveFormsModule, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.user(); as u) {
      <section class="rounded-2xl border border-neutral-200 p-6">
        <h2 class="text-lg font-semibold">Profile picture</h2>
        <div class="mt-4 flex flex-wrap items-center gap-5">
          <div class="relative">
            <app-avatar [src]="u.avatar" [name]="u.name" class="size-24 text-3xl ring-4 ring-neutral-100" />
            @if (uploading()) {
              <span class="absolute inset-0 flex items-center justify-center rounded-full bg-black/40"><span class="size-6 animate-spin rounded-full border-2 border-white/40 border-t-white"></span></span>
            }
          </div>
          <div class="space-y-2">
            <div class="flex flex-wrap gap-2">
              <label class="btn-outline cursor-pointer px-4 py-2.5">
                <app-icon name="camera" class="size-4" /> {{ u.avatar ? 'Change photo' : 'Upload photo' }}
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="sr-only" (change)="onFile($event)" />
              </label>
              @if (u.avatar) {
                <button type="button" (click)="removeAvatar()" class="btn-ghost px-4 py-2.5 text-red-700">Remove</button>
              }
            </div>
            <p class="text-xs text-neutral-500">JPG, PNG, WebP or GIF up to 8MB. We'll crop it to a square.</p>
            @if (avatarError()) {
              <p class="text-xs text-red-600" role="alert">{{ avatarError() }}</p>
            }
          </div>
        </div>
      </section>

      <form [formGroup]="details" (ngSubmit)="saveDetails()" class="mt-6 rounded-2xl border border-neutral-200 p-6" novalidate>
        <h2 class="text-lg font-semibold">Personal information</h2>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label>
            <span class="label">Full name</span>
            <input formControlName="name" autocomplete="name" class="input" [class.input-error]="details.controls.name.touched && details.controls.name.invalid" />
          </label>
          <label>
            <span class="label">Phone number</span>
            <input formControlName="phone" type="tel" autocomplete="tel" class="input" placeholder="024 123 4567" [class.input-error]="details.controls.phone.touched && details.controls.phone.invalid" />
            @if (details.controls.phone.touched && details.controls.phone.invalid) {
              <span class="mt-1 block text-xs text-red-600">Use a Ghana number, e.g. 024 123 4567.</span>
            }
          </label>
        </div>
        <div class="mt-5 flex items-center gap-3">
          <button type="submit" class="btn-primary px-5 py-2.5" [disabled]="details.pristine">Save changes</button>
          @if (!details.pristine) {
            <button type="button" (click)="resetDetails()" class="text-sm text-neutral-600 underline">Discard</button>
          }
        </div>
      </form>

      <form [formGroup]="emailForm" (ngSubmit)="saveEmail()" class="mt-6 rounded-2xl border border-neutral-200 p-6" novalidate>
        <h2 class="text-lg font-semibold">Email address</h2>
        <p class="mt-1 text-sm text-neutral-600">You sign in with <strong class="text-ink">{{ u.email }}</strong>. Order updates are sent here.</p>
        <div class="mt-4 grid gap-4 sm:grid-cols-2">
          <label>
            <span class="label">New email</span>
            <input formControlName="email" type="email" autocomplete="email" class="input" />
          </label>
          <label>
            <span class="label">Current password</span>
            <input formControlName="password" type="password" autocomplete="current-password" class="input" />
          </label>
        </div>
        @if (emailError()) {
          <p class="mt-3 text-sm text-red-600" role="alert">{{ emailError() }}</p>
        }
        <button type="submit" class="btn-outline mt-5 px-5 py-2.5" [disabled]="emailForm.invalid || busy()">Update email</button>
      </form>

      <p class="mt-6 text-xs text-neutral-500">Member since {{ memberSince() }} · {{ u.role === 'seller' ? 'Seller account' : 'Buyer account' }}</p>
    }
  `,
})
export class ProfileEditor {
  protected readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly fb = inject(FormBuilder);

  protected readonly uploading = signal(false);
  protected readonly avatarError = signal('');
  protected readonly emailError = signal('');
  protected readonly busy = signal(false);
  protected readonly memberSince = computed(() => new Date(this.auth.user()?.createdAt ?? Date.now()).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }));

  protected readonly details = this.fb.nonNullable.group({
    name: [this.auth.user()?.name ?? '', [Validators.required, Validators.minLength(2)]],
    phone: [this.auth.user()?.phone ?? '', phoneValidator],
  });
  protected readonly emailForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', Validators.required],
  });

  protected async onFile(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.avatarError.set('');
    this.uploading.set(true);
    const result = await processImage(file, 256, 256, 0.85);
    this.uploading.set(false);
    if (!result.ok) {
      this.avatarError.set(result.error);
      return;
    }
    this.uploading.set(true);
    const saved = await this.auth.setAvatar(result.dataUrl);
    this.uploading.set(false);
    if (!saved.ok) this.avatarError.set(saved.error);
    else this.ui.toast('Profile picture updated');
  }

  protected async removeAvatar(): Promise<void> {
    const r = await this.auth.setAvatar(null);
    this.ui.toast(r.ok ? 'Profile picture removed' : r.error, { tone: r.ok ? 'info' : 'error' });
  }

  protected async saveDetails(): Promise<void> {
    if (this.details.invalid) {
      this.details.markAllAsTouched();
      return;
    }
    const r = await this.auth.updateProfile(this.details.getRawValue());
    if (!r.ok) {
      this.ui.toast(r.error, { tone: 'error' });
      return;
    }
    this.details.markAsPristine();
    this.ui.toast('Your details have been saved');
  }

  protected resetDetails(): void {
    const u = this.auth.user();
    this.details.reset({ name: u?.name ?? '', phone: u?.phone ?? '' });
  }

  protected async saveEmail(): Promise<void> {
    this.busy.set(true);
    const { email, password } = this.emailForm.getRawValue();
    const result = await this.auth.changeEmail(email, password);
    this.busy.set(false);
    if (!result.ok) {
      this.emailError.set(result.error);
      return;
    }
    this.emailError.set('');
    this.emailForm.reset();
    this.ui.toast('Email address updated');
  }
}
