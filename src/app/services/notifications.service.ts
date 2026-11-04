import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api } from '../core/api';
import { Realtime } from '../core/realtime';
import { AuthService } from './auth.service';
import { UiService } from './ui.service';

export type NotificationType = 'message' | 'order' | 'payment' | 'shipping' | 'price' | 'product' | 'account';

export interface AppNotification {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  read: boolean;
  at: string;
}

/** In-app notification centre, delivered by the API and pushed live over the socket. */
@Injectable({ providedIn: 'root' })
export class NotificationsService {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly ui = inject(UiService);
  private readonly list = signal<AppNotification[]>([]);

  readonly mine = this.list.asReadonly();
  readonly unread = computed(() => this.list().filter((n) => !n.read).length);

  constructor() {
    effect(() => {
      const user = this.auth.user()?.id;
      untracked(() => (user ? void this.reload() : this.list.set([])));
    });
    inject(Realtime).on<AppNotification>('notification:new', (n) => {
      if (this.list().some((x) => x.id === n.id)) return;
      this.list.update((l) => [n, ...l].slice(0, 200));
      this.ui.toast(n.title, { tone: 'info', action: { label: 'View', link: n.link } });
    });
  }

  async reload(): Promise<void> {
    try {
      const page = await this.api.page<AppNotification>('/notifications', { limit: 100 });
      this.list.set(page.data);
    } catch {
      // Keep what we have.
    }
  }

  markRead(id: string): void {
    this.list.update((l) => l.map((n) => (n.id === id ? { ...n, read: true } : n)));
    this.api.post(`/notifications/${id}/read`).catch(() => undefined);
  }

  markAllRead(): void {
    this.list.update((l) => l.map((n) => ({ ...n, read: true })));
    this.api.post('/notifications/read-all', {}).catch(() => undefined);
  }

  /** Marks notifications pointing at a link as read (e.g. when the conversation is opened). */
  markReadByLink(link: string): void {
    if (!this.list().some((n) => n.link === link && !n.read)) return;
    this.list.update((l) => l.map((n) => (n.link === link ? { ...n, read: true } : n)));
    this.api.post('/notifications/read-all', { link }).catch(() => undefined);
  }

  clear(): void {
    this.list.set([]);
    this.api.delete('/notifications').catch(() => undefined);
  }
}
