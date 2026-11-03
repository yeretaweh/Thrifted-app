import { computed, inject, Injectable } from '@angular/core';
import { AuthService } from './auth.service';
import { NotificationsService } from './notifications.service';
import { SellersService } from './sellers.service';
import { persistedSignal } from './storage';

export interface ChatMessage {
  id: string;
  from: 'buyer' | 'seller';
  body: string;
  at: string;
}

export interface Conversation {
  id: string;
  buyerEmail: string;
  buyerName: string;
  sellerId: string;
  productId?: string;
  subject: string;
  messages: ChatMessage[];
  buyerReadAt: string;
  sellerReadAt: string;
}

export type SendResult = { ok: true; conversation: Conversation } | { ok: false; error: string };

const MAX_LENGTH = 2000;

/** Buyer ↔ seller conversations. Only the two participants can read or reply. */
@Injectable({ providedIn: 'root' })
export class MessagesService {
  private readonly auth = inject(AuthService);
  private readonly sellers = inject(SellersService);
  private readonly notifications = inject(NotificationsService);
  private readonly all = persistedSignal<Conversation[]>('conversations', []);

  /** Conversations visible to the signed-in user, most recent first. */
  readonly mine = computed(() => {
    const u = this.auth.user();
    if (!u) return [];
    return this.all()
      .filter((c) => (u.role === 'seller' ? c.sellerId === u.sellerId : c.buyerEmail === u.email))
      .sort((a, b) => this.lastAt(b).localeCompare(this.lastAt(a)));
  });

  readonly unread = computed(() => this.mine().filter((c) => this.isUnread(c)).length);

  byId(id: string): Conversation | undefined {
    return this.mine().find((c) => c.id === id);
  }

  isUnread(c: Conversation): boolean {
    const side = this.auth.role() === 'seller' ? 'seller' : 'buyer';
    const readAt = side === 'seller' ? c.sellerReadAt : c.buyerReadAt;
    return c.messages.some((m) => m.from !== side && m.at > readAt);
  }

  /** Existing buyer conversation with a seller about a product, if any. */
  findThread(sellerId: string, productId?: string): Conversation | undefined {
    const email = this.auth.user()?.email;
    return this.all().find((c) => c.buyerEmail === email && c.sellerId === sellerId && c.productId === productId);
  }

  start(sellerId: string, body: string, opts: { productId?: string; subject: string }): SendResult {
    const u = this.auth.user();
    if (!u || u.role !== 'buyer') return { ok: false, error: 'Sign in with a buyer account to message sellers.' };
    if (!this.sellers.byId(sellerId)) return { ok: false, error: 'This seller could not be found.' };
    const existing = this.findThread(sellerId, opts.productId);
    if (existing) return this.send(existing.id, body);
    const text = body.trim();
    if (!text) return { ok: false, error: 'Write a message first.' };
    const now = new Date().toISOString();
    const conversation: Conversation = {
      id: crypto.randomUUID(),
      buyerEmail: u.email,
      buyerName: u.name,
      sellerId,
      productId: opts.productId,
      subject: opts.subject,
      messages: [{ id: crypto.randomUUID(), from: 'buyer', body: text.slice(0, MAX_LENGTH), at: now }],
      buyerReadAt: now,
      sellerReadAt: '',
    };
    this.all.update((list) => [...list, conversation]);
    this.notifyOtherSide(conversation, text);
    return { ok: true, conversation };
  }

  send(conversationId: string, body: string): SendResult {
    const u = this.auth.user();
    const c = this.byId(conversationId);
    if (!u || !c) return { ok: false, error: 'You do not have access to this conversation.' };
    const text = body.trim();
    if (!text) return { ok: false, error: 'Write a message first.' };
    const from = u.role === 'seller' ? 'seller' : 'buyer';
    const now = new Date().toISOString();
    const updated: Conversation = {
      ...c,
      messages: [...c.messages, { id: crypto.randomUUID(), from, body: text.slice(0, MAX_LENGTH), at: now }],
      ...(from === 'seller' ? { sellerReadAt: now } : { buyerReadAt: now }),
    };
    this.all.update((list) => list.map((x) => (x.id === c.id ? updated : x)));
    this.notifyOtherSide(updated, text);
    return { ok: true, conversation: updated };
  }

  markRead(conversationId: string): void {
    const c = this.byId(conversationId);
    if (!c || !this.isUnread(c)) return;
    const now = new Date().toISOString();
    const side = this.auth.role() === 'seller' ? { sellerReadAt: now } : { buyerReadAt: now };
    this.all.update((list) => list.map((x) => (x.id === c.id ? { ...x, ...side } : x)));
  }

  lastAt(c: Conversation): string {
    return c.messages[c.messages.length - 1]?.at ?? '';
  }

  private notifyOtherSide(c: Conversation, text: string): void {
    const last = c.messages[c.messages.length - 1];
    const preview = text.length > 90 ? text.slice(0, 87) + '…' : text;
    if (last.from === 'buyer') {
      for (const email of this.auth.sellerEmails(c.sellerId)) {
        this.notifications.notify(email, { type: 'message', title: `New message from ${c.buyerName}`, body: preview, link: `/seller-hub/messages/${c.id}` });
      }
    } else {
      const shop = this.sellers.byId(c.sellerId)?.name ?? 'A seller';
      this.notifications.notify(c.buyerEmail, { type: 'message', title: `${shop} replied`, body: preview, link: `/account/messages/${c.id}` });
    }
  }
}
