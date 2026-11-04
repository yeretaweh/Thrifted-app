import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Realtime } from '../core/realtime';
import { AuthService } from './auth.service';

export interface ChatMessage {
  id: string;
  from: 'buyer' | 'seller';
  body: string;
  at: string;
}

export interface Conversation {
  id: string;
  buyerId: string;
  buyerName: string;
  sellerId: string;
  sellerName: string;
  productId?: string;
  subject: string;
  /** In the list: the latest message only. After `open()`: the history. */
  messages: ChatMessage[];
  buyerReadAt: string;
  sellerReadAt: string;
  lastMessageAt: string;
  unreadCount: number;
}

export type SendResult = { ok: true; conversation: Conversation } | { ok: false; error: string };

/**
 * Buyer ↔ seller conversations. The API only returns threads the signed-in
 * user takes part in; new messages and read receipts arrive over the socket.
 */
@Injectable({ providedIn: 'root' })
export class MessagesService {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly threads = signal<Conversation[]>([]);
  /** Full histories of threads that have been opened. */
  private readonly histories = signal<Map<string, ChatMessage[]>>(new Map());

  /** Conversations visible to the signed-in user, most recent first. */
  readonly mine = computed(() => {
    const h = this.histories();
    return this.threads()
      .map((c) => (h.has(c.id) ? { ...c, messages: h.get(c.id)! } : c))
      .sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt));
  });

  readonly unread = computed(() => this.mine().filter((c) => this.isUnread(c)).length);

  constructor() {
    effect(() => {
      const user = this.auth.user()?.id;
      untracked(() => {
        this.threads.set([]);
        this.histories.set(new Map());
        if (user && this.auth.role() !== 'admin') void this.reload();
      });
    });
    const rt = inject(Realtime);
    rt.on<{ conversationId: string; message: ChatMessage }>('message:new', ({ conversationId, message }) => this.receive(conversationId, message));
    rt.on<{ conversationId: string; side: 'buyer' | 'seller'; at: string }>('conversation:read', ({ conversationId, side, at }) =>
      this.threads.update((l) => l.map((c) => (c.id === conversationId ? { ...c, ...(side === 'buyer' ? { buyerReadAt: at } : { sellerReadAt: at }), ...(side === this.side() ? { unreadCount: 0 } : {}) } : c))),
    );
  }

  async reload(): Promise<void> {
    try {
      this.threads.set(await this.api.get<Conversation[]>('/conversations'));
    } catch {
      // Keep the current list.
    }
  }

  byId(id: string): Conversation | undefined {
    return this.mine().find((c) => c.id === id);
  }

  /** Fetch a thread's history (needed before showing it). Resolves false if it isn't ours. */
  async open(id: string): Promise<boolean> {
    try {
      const c = await this.api.get<Conversation>(`/conversations/${id}`);
      this.upsert(c);
      this.histories.update((m) => new Map(m).set(id, c.messages));
      return true;
    } catch {
      return false;
    }
  }

  isUnread(c: Conversation): boolean {
    return c.unreadCount > 0;
  }

  /** Existing buyer conversation with a seller about a product, if any. */
  findThread(sellerId: string, productId?: string): Conversation | undefined {
    return this.mine().find((c) => c.sellerId === sellerId && (c.productId ?? undefined) === (productId ?? undefined));
  }

  async start(sellerId: string, body: string, opts: { productId?: string; subject: string }): Promise<SendResult> {
    if (this.auth.role() !== 'buyer') return { ok: false, error: 'Sign in with a buyer account to message sellers.' };
    if (!body.trim()) return { ok: false, error: 'Write a message first.' };
    try {
      const c = await this.api.post<Conversation>('/conversations', { sellerId, productId: opts.productId, subject: opts.subject, body });
      this.upsert(c);
      this.histories.update((m) => new Map(m).set(c.id, c.messages));
      return { ok: true, conversation: c };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  async send(conversationId: string, body: string): Promise<SendResult> {
    if (!body.trim()) return { ok: false, error: 'Write a message first.' };
    try {
      const m = await this.api.post<ChatMessage>(`/conversations/${conversationId}/messages`, { body });
      this.receive(conversationId, m);
      return { ok: true, conversation: this.byId(conversationId)! };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  markRead(conversationId: string): void {
    const c = this.byId(conversationId);
    if (!c || !this.isUnread(c)) return;
    this.threads.update((l) => l.map((x) => (x.id === conversationId ? { ...x, unreadCount: 0 } : x)));
    this.api.post(`/conversations/${conversationId}/read`).catch(() => undefined);
  }

  lastAt(c: Conversation): string {
    return c.lastMessageAt;
  }

  private side(): 'buyer' | 'seller' {
    return this.auth.role() === 'seller' ? 'seller' : 'buyer';
  }

  /** Adds a message (ours, or pushed over the socket) without duplicating it. */
  private receive(conversationId: string, m: ChatMessage): void {
    const known = this.threads().some((c) => c.id === conversationId);
    if (!known) {
      void this.reload();
      return;
    }
    const mine = m.from === this.side();
    this.histories.update((map) => {
      const list = map.get(conversationId);
      if (!list || list.some((x) => x.id === m.id)) return map;
      return new Map(map).set(conversationId, [...list, m]);
    });
    this.threads.update((l) =>
      l.map((c) => (c.id === conversationId && c.messages.at(-1)?.id !== m.id ? { ...c, messages: [m], lastMessageAt: m.at, unreadCount: mine ? 0 : c.unreadCount + 1 } : c)),
    );
  }

  private upsert(c: Conversation): void {
    const summary = { ...c, messages: c.messages.slice(-1) };
    this.threads.update((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? summary : x)) : [summary, ...l]));
  }
}
