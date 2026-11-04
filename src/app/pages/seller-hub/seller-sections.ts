import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AccountSettings } from '../../components/account/account-settings';
import { MessagesView } from '../../components/account/messages-view';
import { ProfileEditor } from '../../components/account/profile-editor';
import { Avatar } from '../../components/avatar/avatar';
import { AuthService } from '../../services/auth.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';

@Component({
  selector: 'app-seller-shop',
  imports: [FormsModule, RouterLink, Avatar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (shop(); as s) {
      <h1 class="heading-display text-4xl">Shop profile</h1>
      <p class="mt-1 text-sm text-neutral-600">This is what buyers see on <a [routerLink]="['/sellers', s.id]" class="underline">your public shop page</a>. Your logo is your account profile picture.</p>
      <form (submit)="$event.preventDefault(); save()" class="mt-6 space-y-4 rounded-2xl border border-neutral-200 p-6">
        <div class="flex items-center gap-4">
          <app-avatar [src]="s.avatar" [name]="draft().name" class="size-16 text-xl" />
          <a routerLink="/seller-hub/account" class="text-sm font-semibold underline">Change logo</a>
        </div>
        <div class="grid gap-4 sm:grid-cols-2">
          <label><span class="label">Shop name</span><input class="input" [ngModel]="draft().name" (ngModelChange)="patch({ name: $event })" name="name" maxlength="50" /></label>
          <label><span class="label">Location</span><input class="input" [ngModel]="draft().location" (ngModelChange)="patch({ location: $event })" name="location" /></label>
          <label><span class="label">Specialty</span><input class="input" [ngModel]="draft().specialty" (ngModelChange)="patch({ specialty: $event })" name="specialty" /></label>
          <label><span class="label">Typical response time</span>
            <select class="input" [ngModel]="draft().responseTime" (ngModelChange)="patch({ responseTime: $event })" name="response">
              @for (r of responseTimes; track r) {<option [value]="r">{{ r }}</option>}
            </select>
          </label>
          <label class="sm:col-span-2"><span class="label">About your shop</span><textarea class="input min-h-28" [ngModel]="draft().bio" (ngModelChange)="patch({ bio: $event })" name="bio" maxlength="600"></textarea></label>
        </div>
        @if (error()) {
          <p class="text-sm text-red-600" role="alert">{{ error() }}</p>
        }
        <button type="submit" class="btn-primary px-5 py-2.5">Save shop profile</button>
      </form>
    }
  `,
})
export class SellerShop {
  private readonly auth = inject(AuthService);
  private readonly sellers = inject(SellersService);
  private readonly ui = inject(UiService);
  protected readonly shop = computed(() => this.sellers.byId(this.auth.user()?.sellerId));
  protected readonly responseTimes = ['within 30 minutes', 'within 1 hour', 'within 2 hours', 'within 4 hours', 'within a day'];
  protected readonly error = signal('');
  protected readonly draft = signal({
    name: this.shop()?.name ?? '',
    location: this.shop()?.location ?? '',
    specialty: this.shop()?.specialty ?? '',
    responseTime: this.shop()?.responseTime ?? 'within a day',
    bio: this.shop()?.bio ?? '',
  });

  protected patch(p: Partial<{ name: string; location: string; specialty: string; responseTime: string; bio: string }>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  protected async save(): Promise<void> {
    const d = this.draft();
    if (d.name.trim().length < 3 || d.location.trim().length < 3) {
      this.error.set('Shop name and location need at least 3 characters.');
      return;
    }
    this.error.set('');
    const r = await this.sellers.update({ name: d.name.trim(), location: d.location.trim(), specialty: d.specialty.trim(), responseTime: d.responseTime, bio: d.bio.trim() });
    if (!r.ok) {
      this.error.set(r.error);
      return;
    }
    this.ui.toast('Shop profile saved');
  }
}

@Component({
  selector: 'app-seller-messages',
  imports: [MessagesView],
  template: `
    <h1 class="heading-display mb-6 text-4xl">Messages</h1>
    <app-messages-view [id]="id()" basePath="/seller-hub/messages" />
  `,
})
export class SellerMessages {
  readonly id = input<string>();
}

@Component({
  selector: 'app-seller-account',
  imports: [ProfileEditor],
  template: `
    <h1 class="heading-display mb-6 text-4xl">Account</h1>
    <app-profile-editor />
  `,
})
export class SellerAccount {}

@Component({
  selector: 'app-seller-settings',
  imports: [AccountSettings],
  template: `
    <h1 class="heading-display mb-6 text-4xl">Settings</h1>
    <app-account-settings />
  `,
})
export class SellerSettings {}
