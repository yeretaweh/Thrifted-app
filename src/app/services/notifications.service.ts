import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import { AuthService, NotificationPrefs } from './auth.service';
import { persistedSignal } from './storage';
import { UiService } from './ui.service';

export type NotificationType = 'message' | 'order' | 'price' | 'account';

export interface AppNotification {
  id: string;
  /** Recipient account email. */
  email: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  at: string;
}

const PREF_FOR: Record<NotificationType, keyof NotificationPrefs | null> = {
  message: 'messages',
  order: 'orderUpdates',
  price: 'priceDrops',
  account: null,
};

/** In-app notification centre. New items for the signed-in user also raise a toast. */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly all = persistedSignal<AppNotification[]>('notifications', []);

  readonly mine = computed(() => {
    const email = this.auth.user()?.email;
    return email ? this.all().filter((n) => n.email === email).sort((a, b) => b.at.localeCompare(a.at)) : [];
  });
  readonly unread = computed(() => this.mine().filter((n) => !n.read).length);

  constructor() {
    // Toast when something new arrives — including from another tab (e.g. a seller replying).
    let seen = new Set(untracked(this.mine).map((n) => n.id));
    let lastUser = untracked(this.auth.user)?.email;
    effect(() => {
      const list = this.mine();
      const user = this.auth.user()?.email;
      untracked(() => {
        if (user !== lastUser) {
          lastUser = user;
          seen = new Set(list.map((n) => n.id));
          return;
        }
        for (const n of list) {
          if (!seen.has(n.id) && !n.read) this.ui.toast(n.title, { tone: 'info', action: { label: 'View', link: n.link } });
          seen.add(n.id);
        }
      });
    });
  }

  /** Delivers to a recipient unless they have switched that notification type off. */
  notify(email: string, n: Omit<AppNotification, 'id' | 'email' | 'read' | 'at'>): void {
    const pref = PREF_FOR[n.type];
    if (pref && !this.auth.notificationPrefs(email)[pref]) return;
    const item: AppNotification = { ...n, id: crypto.randomUUID(), email, read: false, at: new Date().toISOString() };
    this.all.update((list) => [item, ...list].slice(0, 400));
  }

  markRead(id: string): void {
    this.all.update((list) => list.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }

  markAllRead(): void {
    const email = this.auth.user()?.email;
    this.all.update((list) => list.map((n) => (n.email === email ? { ...n, read: true } : n)));
  }

  /** Marks notifications pointing at a link as read (e.g. when the conversation is opened). */
  markReadByLink(link: string): void {
    const email = this.auth.user()?.email;
    if (this.mine().some((n) => n.link === link && !n.read)) {
      this.all.update((list) => list.map((n) => (n.email === email && n.link === link ? { ...n, read: true } : n)));
    }
  }

  clear(): void {
    const email = this.auth.user()?.email;
    this.all.update((list) => list.filter((n) => n.email !== email));
  }
}
