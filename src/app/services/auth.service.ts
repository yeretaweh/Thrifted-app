import { computed, inject, Injectable, signal } from '@angular/core';
import { Api, ApiError, dataUrlToBlob, SessionPayload, SessionStore } from '../core/api';
import { Department } from '../models/product';

export type Role = 'buyer' | 'seller' | 'admin';

export interface Address {
  id: string;
  label: string;
  fullName: string;
  phone: string;
  region: string;
  city: string;
  street: string;
  gps?: string;
  isDefault: boolean;
}

export interface NotificationPrefs {
  messages: boolean;
  orderUpdates: boolean;
  priceDrops: boolean;
  promotions: boolean;
  /** Channels beyond in-app. Email is delivered by the API; SMS is stored for when a provider is connected. */
  email: boolean;
  sms: boolean;
}

export interface Preferences {
  hideSoldOut: boolean;
  preferredDepartment: Department | 'all';
}

/** The signed-in account as returned by `GET /api/v1/auth/me`. */
export interface User {
  id: string;
  email: string;
  name: string;
  phone: string;
  avatar?: string;
  role: Role;
  sellerId?: string;
  emailVerified: boolean;
  createdAt: string;
  addresses: Address[];
  notifications: NotificationPrefs;
  preferences: Preferences;
}

export type AuthResult = { ok: true; user: User } | { ok: false; error: string; code?: string };
export type Result = { ok: true } | { ok: false; error: string; code?: string };

export const DEFAULT_NOTIFICATIONS: NotificationPrefs = { messages: true, orderUpdates: true, priceDrops: true, promotions: false, email: true, sms: false };

/** Demo accounts created by the backend seed in development (`npm run db:seed`). */
export const DEMO_PASSWORD = { buyer: 'DemoPassword123', seller: 'DemoPassword123', admin: 'AdminPassword123' };
export const DEMO_BUYER = { email: 'ama@example.com', name: 'Demo Buyer' };
export const DEMO_ADMIN = { email: 'admin@example.com' };
export const demoSellerEmail = (sellerId: string) => `${sellerId}@example.com`;

const fail = (err: unknown): { ok: false; error: string; code: string } => {
  const e = ApiError.from(err);
  return { ok: false, error: e.message, code: e.code };
};

/**
 * Accounts and sessions backed by the API. The access token lives in memory
 * (SessionStore); the refresh token is an httpOnly cookie the browser sends to
 * /auth/refresh, so a reload restores the session without storing secrets in
 * localStorage. Sign-in/out is broadcast to other tabs.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(Api);
  private readonly session = inject(SessionStore);
  private readonly channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('taweh-auth') : null;
  private readonly current = signal<User | null>(null);
  /** Resolves once the startup session check has finished (guards wait for it). */
  readonly ready: Promise<void>;

  readonly user = this.current.asReadonly();
  readonly isLoggedIn = computed(() => !!this.current());
  readonly role = computed(() => this.current()?.role ?? null);
  readonly token = this.session.token.asReadonly();

  constructor() {
    this.session.onRefreshed = (s) => this.current.set((s?.user as User) ?? null);
    this.channel?.addEventListener('message', (e: MessageEvent<{ type: 'login' | 'logout' }>) => {
      if (e.data.type === 'logout') this.clear();
      else void this.session.refresh();
    });
    this.ready = this.session.refresh().then(() => undefined);
  }

  get currentUser(): User | null {
    return this.current();
  }

  // ── Sign up / in / out ─────────────────────────────────────

  async register(input: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    role: 'buyer' | 'seller';
    shop?: { name: string; location: string; specialty: string; focus: 'fashion' | 'tech' };
  }): Promise<AuthResult> {
    try {
      const s = await this.api.post<SessionPayload<User>>('/auth/register', { ...input, phone: input.phone || undefined });
      return this.start(s);
    } catch (err) {
      return fail(err);
    }
  }

  async login(email: string, password: string, remember = true): Promise<AuthResult> {
    try {
      return this.start(await this.api.post<SessionPayload<User>>('/auth/login', { email, password, remember }));
    } catch (err) {
      return fail(err);
    }
  }

  async logout(): Promise<void> {
    try {
      await this.api.post('/auth/logout');
    } catch {
      // Signing out locally still matters if the network is down.
    }
    this.clear();
    this.channel?.postMessage({ type: 'logout' });
  }

  // ── Password reset & verification ──────────────────────────

  /** The API always reports success. `code` is only present in development when no mail server is connected. */
  async requestPasswordReset(email: string): Promise<{ sent: boolean; code?: string; error?: string }> {
    try {
      const r = await this.api.post<{ sent: boolean; devPreview?: { code: string } }>('/auth/forgot-password', { email });
      return { sent: r.sent, code: r.devPreview?.code };
    } catch (err) {
      return { sent: false, error: ApiError.from(err).message };
    }
  }

  async resetPassword(email: string, code: string, newPassword: string): Promise<Result> {
    try {
      await this.api.post('/auth/reset-password', { email, code, password: newPassword });
      this.clear();
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  async verifyEmail(token: string): Promise<Result> {
    try {
      await this.api.post('/auth/verify-email', { token });
      if (this.current()) await this.reloadMe();
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  async resendVerification(): Promise<{ ok: boolean; error?: string; previewToken?: string }> {
    try {
      const r = await this.api.post<{ sent: boolean; devPreview?: { verificationToken: string } }>('/auth/resend-verification');
      return { ok: true, previewToken: r.devPreview?.verificationToken };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  // ── Account management (current user) ──────────────────────

  async updateProfile(patch: { name?: string; phone?: string }): Promise<Result> {
    return this.mutate(() => this.api.patch<User>('/users/me', patch));
  }

  async changeEmail(newEmail: string, password: string): Promise<Result> {
    return this.mutate(() => this.api.patch<User>('/users/me/email', { email: newEmail, password }));
  }

  /** Uploads a (browser-compressed) photo, or removes it with `null`. The API re-encodes it and strips metadata. */
  async setAvatar(dataUrl: string | null): Promise<Result> {
    if (!dataUrl) return this.mutate(() => this.api.delete<User>('/users/me/avatar'));
    const form = new FormData();
    form.append('file', dataUrlToBlob(dataUrl), 'avatar.jpg');
    return this.mutate(() => this.api.put<User>('/users/me/avatar', form));
  }

  async changePassword(current: string, next: string): Promise<Result> {
    try {
      const s = await this.api.post<SessionPayload<User>>('/auth/change-password', { current, next });
      this.start(s);
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  async saveAddress(address: Omit<Address, 'id'> & { id?: string }): Promise<Result> {
    const { id, ...body } = address;
    try {
      if (id) await this.api.patch(`/users/me/addresses/${id}`, { ...body, gps: body.gps ?? '' });
      else await this.api.post('/users/me/addresses', body);
      await this.reloadMe();
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  async deleteAddress(id: string): Promise<Result> {
    try {
      await this.api.delete(`/users/me/addresses/${id}`);
      await this.reloadMe();
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  async setDefaultAddress(id: string): Promise<Result> {
    try {
      await this.api.post(`/users/me/addresses/${id}/default`);
      await this.reloadMe();
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }

  /** Optimistic: the switch flips at once and rolls back if the API refuses. */
  async updateNotifications(prefs: NotificationPrefs): Promise<Result> {
    const before = this.current();
    if (before) this.current.set({ ...before, notifications: prefs });
    const r = await this.mutate(() => this.api.patch<User>('/users/me/notifications', prefs));
    if (!r.ok) this.current.set(before);
    return r;
  }

  async updatePreferences(prefs: Preferences): Promise<Result> {
    const before = this.current();
    if (before) this.current.set({ ...before, preferences: prefs });
    const r = await this.mutate(() => this.api.patch<User>('/users/me/preferences', prefs));
    if (!r.ok) this.current.set(before);
    return r;
  }

  async reloadMe(): Promise<void> {
    this.current.set(await this.api.get<User>('/users/me'));
  }

  // ── Internals ───────────────────────────────────────────────

  private start(s: SessionPayload<User>): AuthResult {
    this.session.token.set(s.accessToken);
    this.current.set(s.user);
    this.channel?.postMessage({ type: 'login' });
    return { ok: true, user: s.user };
  }

  private clear(): void {
    this.session.token.set(null);
    this.current.set(null);
  }

  private async mutate(call: () => Promise<User>): Promise<Result> {
    try {
      this.current.set(await call());
      return { ok: true };
    } catch (err) {
      return fail(err);
    }
  }
}
