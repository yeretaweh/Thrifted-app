import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AccountSettings } from '../../components/account/account-settings';
import { MessagesView } from '../../components/account/messages-view';
import { ProfileEditor } from '../../components/account/profile-editor';
import { Icon, IconName } from '../../components/icon/icon';
import { NotificationsService, NotificationType } from '../../services/notifications.service';
import { Cart } from '../cart/cart';

@Component({
  selector: 'app-account-profile',
  imports: [ProfileEditor],
  template: `
    <h1 class="heading-display mb-6 text-4xl">My account</h1>
    <app-profile-editor />
  `,
})
export class AccountProfile {}

@Component({
  selector: 'app-account-settings-page',
  imports: [AccountSettings],
  template: `
    <h1 class="heading-display text-4xl">Settings</h1>
    <p class="mt-1 mb-6 text-sm text-neutral-600">Security, notifications, addresses and preferences.</p>
    <app-account-settings />
  `,
})
export class AccountSettingsPage {}

@Component({
  selector: 'app-account-messages',
  imports: [MessagesView],
  template: `
    <h1 class="heading-display mb-6 text-4xl">Messages</h1>
    <app-messages-view [id]="id()" basePath="/account/messages" />
  `,
})
export class AccountMessages {
  readonly id = input<string>();
}

@Component({
  selector: 'app-account-cart',
  imports: [Cart],
  template: `<app-cart [embedded]="true" />`,
})
export class AccountCart {}

const TYPE_ICON: Record<NotificationType, IconName> = { message: 'chat', order: 'package', payment: 'lock', shipping: 'truck', price: 'tag', product: 'store', account: 'user' };

@Component({
  selector: 'app-account-notifications',
  imports: [RouterLink, DatePipe, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 class="heading-display text-4xl">Notifications</h1>
        <p class="mt-1 text-sm text-neutral-600">{{ notifications.unread() }} unread</p>
      </div>
      <div class="flex gap-2">
        @if (notifications.unread()) {
          <button type="button" (click)="notifications.markAllRead()" class="btn-outline px-4 py-2 text-xs">Mark all as read</button>
        }
        @if (notifications.mine().length) {
          <button type="button" (click)="notifications.clear()" class="btn-ghost px-4 py-2 text-xs">Clear all</button>
        }
      </div>
    </div>
    <ul class="mt-6 divide-y divide-neutral-200 rounded-2xl border border-neutral-200">
      @for (n of notifications.mine(); track n.id) {
        <li>
          <a [routerLink]="n.link" (click)="notifications.markRead(n.id)" class="flex gap-4 p-4 transition hover:bg-neutral-50" [class.bg-brand-50]="!n.read">
            <span class="flex size-10 shrink-0 items-center justify-center rounded-full bg-neutral-100"><app-icon [name]="icon[n.type]" class="size-5" /></span>
            <span class="min-w-0 flex-1">
              <span class="block text-sm" [class]="n.read ? 'font-medium' : 'font-bold'">{{ n.title }}</span>
              <span class="block text-sm text-neutral-600">{{ n.body }}</span>
              <span class="mt-1 block text-xs text-neutral-400">{{ n.at | date: 'EEE d MMM, HH:mm' }}</span>
            </span>
            @if (!n.read) {
              <span class="mt-2 size-2.5 shrink-0 rounded-full bg-brand-500" aria-label="Unread"></span>
            }
          </a>
        </li>
      } @empty {
        <li class="px-6 py-14 text-center">
          <app-icon name="bell" class="mx-auto size-10 text-neutral-300" />
          <p class="mt-3 font-semibold">No notifications</p>
          <p class="mt-1 text-sm text-neutral-600">Order updates, replies from sellers and price drops will appear here.</p>
        </li>
      }
    </ul>
  `,
})
export class AccountNotifications {
  protected readonly notifications = inject(NotificationsService);
  protected readonly icon = TYPE_ICON;
}
