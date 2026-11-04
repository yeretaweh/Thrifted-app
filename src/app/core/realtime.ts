import { effect, inject, Injectable, untracked } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { SessionStore } from './api';

type Handler = (payload: unknown) => void;

/**
 * One Socket.IO connection per tab to `/realtime`, authenticated with the
 * current access token and re-established whenever the token changes
 * (sign-in, refresh, sign-out). Services subscribe with `on()`.
 */
@Injectable({ providedIn: 'root' })
export class Realtime {
  private readonly session = inject(SessionStore);
  private socket: Socket | null = null;
  private readonly handlers = new Map<string, Set<Handler>>();

  constructor() {
    effect(() => {
      const token = this.session.token();
      untracked(() => this.connect(token));
    });
  }

  on<T>(event: string, handler: (payload: T) => void): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
      this.socket?.on(event, (p: unknown) => this.dispatch(event, p));
    }
    set.add(handler as Handler);
    return () => set!.delete(handler as Handler);
  }

  private dispatch(event: string, payload: unknown): void {
    for (const h of this.handlers.get(event) ?? []) h(payload);
  }

  private connect(token: string | null): void {
    this.socket?.disconnect();
    this.socket = null;
    if (!token || typeof window === 'undefined') return;
    const s = io('/realtime', { auth: { token }, transports: ['websocket', 'polling'], reconnectionDelayMax: 10_000 });
    for (const event of this.handlers.keys()) s.on(event, (p: unknown) => this.dispatch(event, p));
    s.on('auth_error', () => {
      // Token went stale between refreshes: get a new one (the effect reconnects).
      void this.session.refresh();
    });
    this.socket = s;
  }
}
