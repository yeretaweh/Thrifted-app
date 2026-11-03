import { computed, inject, Injectable, signal } from '@angular/core';
import { Department } from '../models/product';
import { SELLERS } from '../data/sellers';
import { SellersService } from './sellers.service';
import { persistedSignal, readStore, removeStore, writeStore } from './storage';

export type Role = 'buyer' | 'seller';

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
  /** Channels beyond in-app; stored for when email/SMS delivery is connected. */
  email: boolean;
  sms: boolean;
}

export interface Preferences {
  hideSoldOut: boolean;
  preferredDepartment: Department | 'all';
}

interface Account {
  email: string;
  name: string;
  phone: string;
  avatar?: string;
  role: Role;
  sellerId?: string;
  passwordHash: string;
  /** Absent on accounts created before PBKDF2 hashing (legacy SHA-256). */
  salt?: string;
  /** Bumped on password change/reset to sign out every other session. */
  sessionVersion: number;
  createdAt: string;
  addresses: Address[];
  notifications: NotificationPrefs;
  preferences: Preferences;
  reset?: { codeHash: string; expiresAt: number; attempts: number };
}

export type User = Omit<Account, 'passwordHash' | 'salt' | 'sessionVersion' | 'reset'>;

interface Session {
  email: string;
  version: number;
  expiresAt: number;
}

export type AuthResult = { ok: true; user: User } | { ok: false; error: string };
export type Result = { ok: true } | { ok: false; error: string };

export const DEFAULT_NOTIFICATIONS: NotificationPrefs = { messages: true, orderUpdates: true, priceDrops: true, promotions: false, email: true, sms: false };
const DEFAULT_PREFERENCES: Preferences = { hideSoldOut: false, preferredDepartment: 'all' };

const SESSION_KEY = 'session';
const REMEMBER_MS = 30 * 86_400_000;
const SESSION_MS = 12 * 3_600_000;
const RESET_MS = 15 * 60_000;
const PBKDF2_ITERATIONS = 120_000;

/** Demo accounts so both sides of the marketplace can be explored without a backend. */
export const DEMO_PASSWORD = { buyer: 'DemoPassword123', seller: 'DemoPassword123' };
export const DEMO_BUYER = { email: 'ama@example.com', name: 'Demo Buyer' };
export const demoSellerEmail = (sellerId: string) => `${sellerId}@example.com`;

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes = 16): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)).buffer);
}

async function pbkdf2(password: string, saltHex: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const salt = new Uint8Array(saltHex.match(/../g)!.map((h) => parseInt(h, 16)));
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PBKDF2_ITERATIONS }, key, 256));
}

async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

/** Constant-time comparison so hash checks don't leak timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const normalise = (email: string) => email.trim().toLowerCase();

/**
 * Client-side accounts with PBKDF2-hashed passwords, expiring sessions and
 * role-based access. Swap for API calls when a backend exists — the public
 * methods are what the rest of the app depends on.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly sellers = inject(SellersService);
  private readonly accounts = persistedSignal<Account[]>('accounts', []);
  private readonly session = signal<Session | null>(this.readSession());
  /** Resolves once demo accounts exist (first visit only does any work). */
  readonly ready: Promise<void>;

  private readonly account = computed(() => {
    const s = this.session();
    if (!s || s.expiresAt < Date.now()) return null;
    const a = this.accounts().find((x) => x.email === s.email);
    return a && a.sessionVersion === s.version ? a : null;
  });

  readonly user = computed<User | null>(() => {
    const a = this.account();
    if (!a) return null;
    const { passwordHash: _h, salt: _s, sessionVersion: _v, reset: _r, ...user } = a;
    return user;
  });
  readonly isLoggedIn = computed(() => !!this.user());
  readonly role = computed(() => this.user()?.role ?? null);

  constructor() {
    removeStore('user'); // Session format from before roles existed.
    window.addEventListener('storage', (e) => {
      if (e.key === `taweh_${SESSION_KEY}`) this.session.set(this.readSession());
    });
    this.ready = this.seedDemoAccounts();
  }

  get currentUser(): User | null {
    return this.user();
  }

  accountName(email: string): string | undefined {
    return this.accounts().find((a) => a.email === normalise(email))?.name;
  }

  /** Emails of the accounts that manage a shop (for routing messages/notifications). */
  sellerEmails(sellerId: string): string[] {
    return this.accounts().filter((a) => a.sellerId === sellerId).map((a) => a.email);
  }

  notificationPrefs(email: string): NotificationPrefs {
    return this.accounts().find((a) => a.email === normalise(email))?.notifications ?? DEFAULT_NOTIFICATIONS;
  }

  // ── Sign up / in / out ─────────────────────────────────────

  async register(input: {
    name: string;
    email: string;
    password: string;
    phone?: string;
    role: Role;
    shop?: { name: string; location: string; specialty: string; focus: 'fashion' | 'tech' };
  }): Promise<AuthResult> {
    const email = normalise(input.email);
    if (this.accounts().some((a) => a.email === email)) {
      return { ok: false, error: 'An account with this email already exists. Try signing in instead.' };
    }
    if (input.role === 'seller' && !input.shop) return { ok: false, error: 'Please tell us about your shop.' };
    const salt = randomHex();
    const sellerId =
      input.role === 'seller' ? this.sellers.create({ ...input.shop!, owner: input.name }).id : undefined;
    const account: Account = {
      email,
      name: input.name.trim(),
      phone: input.phone?.trim() ?? '',
      role: input.role,
      sellerId,
      passwordHash: await pbkdf2(input.password, salt),
      salt,
      sessionVersion: 1,
      createdAt: new Date().toISOString(),
      addresses: [],
      notifications: { ...DEFAULT_NOTIFICATIONS },
      preferences: { ...DEFAULT_PREFERENCES },
    };
    this.accounts.update((list) => [...list, account]);
    this.startSession(account, true);
    return { ok: true, user: this.user()! };
  }

  async login(emailInput: string, password: string, remember = true): Promise<AuthResult> {
    await this.ready;
    const email = normalise(emailInput);
    const account = this.accounts().find((a) => a.email === email);
    if (!account || !(await this.verify(account, password))) {
      return { ok: false, error: 'Incorrect email or password.' };
    }
    this.startSession(this.accounts().find((a) => a.email === email)!, remember);
    return { ok: true, user: this.user()! };
  }

  logout(): void {
    this.session.set(null);
    removeStore(SESSION_KEY);
    removeStore(SESSION_KEY, sessionStorage);
  }

  // ── Password reset ─────────────────────────────────────────

  /**
   * Issues a 6-digit code valid for 15 minutes. With no mail server connected
   * the code is returned so the UI can show it; a real backend would email it.
   */
  async requestPasswordReset(emailInput: string): Promise<{ sent: boolean; code?: string }> {
    await this.ready;
    const email = normalise(emailInput);
    if (!this.accounts().some((a) => a.email === email)) return { sent: false };
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const codeHash = await sha256(`${email}:${code}`);
    this.patch(email, { reset: { codeHash, expiresAt: Date.now() + RESET_MS, attempts: 0 } });
    return { sent: true, code };
  }

  async resetPassword(emailInput: string, code: string, newPassword: string): Promise<Result> {
    const email = normalise(emailInput);
    const account = this.accounts().find((a) => a.email === email);
    const reset = account?.reset;
    if (!account || !reset) return { ok: false, error: 'This reset code is invalid. Please request a new one.' };
    if (reset.expiresAt < Date.now()) return { ok: false, error: 'This code has expired. Please request a new one.' };
    if (reset.attempts >= 5) return { ok: false, error: 'Too many attempts. Please request a new code.' };
    if (!safeEqual(await sha256(`${email}:${code.trim()}`), reset.codeHash)) {
      this.patch(email, { reset: { ...reset, attempts: reset.attempts + 1 } });
      return { ok: false, error: `That code isn't right. ${4 - reset.attempts} attempts left.` };
    }
    const salt = randomHex();
    this.patch(email, { passwordHash: await pbkdf2(newPassword, salt), salt, reset: undefined, sessionVersion: account.sessionVersion + 1 });
    this.logout();
    return { ok: true };
  }

  // ── Account management (current user) ──────────────────────

  updateProfile(patch: { name?: string; phone?: string }): void {
    const a = this.requireAccount();
    this.patch(a.email, { name: patch.name?.trim() ?? a.name, phone: patch.phone?.trim() ?? a.phone });
  }

  async changeEmail(newEmailInput: string, password: string): Promise<Result> {
    const a = this.requireAccount();
    const newEmail = normalise(newEmailInput);
    if (newEmail === a.email) return { ok: true };
    if (!(await this.verify(a, password))) return { ok: false, error: 'Your current password is incorrect.' };
    if (this.accounts().some((x) => x.email === newEmail)) return { ok: false, error: 'That email is already in use.' };
    this.accounts.update((list) => list.map((x) => (x.email === a.email ? { ...x, email: newEmail } : x)));
    this.startSession({ ...a, email: newEmail }, this.isRemembered());
    return { ok: true };
  }

  setAvatar(dataUrl: string | null): Result {
    const a = this.requireAccount();
    const before = this.accounts();
    this.accounts.update((list) => list.map((x) => (x.email === a.email ? { ...x, avatar: dataUrl ?? undefined } : x)));
    // Avatars are images; make sure they actually fit in storage before keeping them.
    if (!writeStore('accounts', this.accounts())) {
      this.accounts.set(before);
      return { ok: false, error: 'There is not enough storage space for this image. Try a smaller photo.' };
    }
    if (a.sellerId) this.sellers.update(a.sellerId, { avatar: dataUrl ?? '' });
    return { ok: true };
  }

  async changePassword(current: string, next: string): Promise<Result> {
    const a = this.requireAccount();
    if (!(await this.verify(a, current))) return { ok: false, error: 'Your current password is incorrect.' };
    if (current === next) return { ok: false, error: 'Choose a password you have not used here before.' };
    const salt = randomHex();
    const version = a.sessionVersion + 1;
    this.patch(a.email, { passwordHash: await pbkdf2(next, salt), salt, sessionVersion: version });
    // Keep this session; every other device/tab is signed out.
    this.startSession({ ...a, sessionVersion: version }, this.isRemembered());
    return { ok: true };
  }

  saveAddress(address: Omit<Address, 'id'> & { id?: string }): Address {
    const a = this.requireAccount();
    const saved: Address = { ...address, id: address.id ?? randomHex(6) };
    let list = a.addresses.some((x) => x.id === saved.id) ? a.addresses.map((x) => (x.id === saved.id ? saved : x)) : [...a.addresses, saved];
    if (saved.isDefault || list.length === 1) list = list.map((x) => ({ ...x, isDefault: x.id === saved.id }));
    this.patch(a.email, { addresses: list });
    return saved;
  }

  deleteAddress(id: string): void {
    const a = this.requireAccount();
    let list = a.addresses.filter((x) => x.id !== id);
    if (list.length && !list.some((x) => x.isDefault)) list = list.map((x, i) => ({ ...x, isDefault: i === 0 }));
    this.patch(a.email, { addresses: list });
  }

  setDefaultAddress(id: string): void {
    const a = this.requireAccount();
    this.patch(a.email, { addresses: a.addresses.map((x) => ({ ...x, isDefault: x.id === id })) });
  }

  updateNotifications(prefs: NotificationPrefs): void {
    this.patch(this.requireAccount().email, { notifications: prefs });
  }

  updatePreferences(prefs: Preferences): void {
    this.patch(this.requireAccount().email, { preferences: prefs });
  }

  // ── Internals ───────────────────────────────────────────────

  private requireAccount(): Account {
    const a = this.account();
    if (!a) throw new Error('Not signed in');
    return a;
  }

  private patch(email: string, patch: Partial<Account>): void {
    this.accounts.update((list) => list.map((a) => (a.email === email ? { ...a, ...patch } : a)));
  }

  private async verify(account: Account, password: string): Promise<boolean> {
    if (account.salt) return safeEqual(await pbkdf2(password, account.salt), account.passwordHash);
    // Legacy SHA-256 hash: verify, then upgrade to PBKDF2 transparently.
    if (!safeEqual(await sha256(`${account.email}::${password}`), account.passwordHash)) return false;
    const salt = randomHex();
    this.patch(account.email, { passwordHash: await pbkdf2(password, salt), salt });
    return true;
  }

  private startSession(account: Pick<Account, 'email' | 'sessionVersion'>, remember: boolean): void {
    const session: Session = { email: account.email, version: account.sessionVersion, expiresAt: Date.now() + (remember ? REMEMBER_MS : SESSION_MS) };
    removeStore(SESSION_KEY);
    removeStore(SESSION_KEY, sessionStorage);
    writeStore(SESSION_KEY, session, remember ? localStorage : sessionStorage);
    this.session.set(session);
  }

  private isRemembered(): boolean {
    return !!readStore<Session | null>(SESSION_KEY, null);
  }

  private readSession(): Session | null {
    const s = readStore<Session | null>(SESSION_KEY, null) ?? readStore<Session | null>(SESSION_KEY, null, sessionStorage);
    return s && s.expiresAt > Date.now() ? s : null;
  }

  /** Accounts from before roles existed get buyer defaults. */
  private migrate(): void {
    this.accounts.update((list) =>
      list.map((a) => ({
        ...a,
        phone: a.phone ?? '',
        role: a.role ?? 'buyer',
        sessionVersion: a.sessionVersion ?? 1,
        addresses: a.addresses ?? [],
        notifications: a.notifications ?? { ...DEFAULT_NOTIFICATIONS },
        preferences: a.preferences ?? { ...DEFAULT_PREFERENCES },
      })),
    );
  }

  private async seedDemoAccounts(): Promise<void> {
    this.migrate();
    const existing = new Set(this.accounts().map((a) => a.email));
    const wanted: Omit<Account, 'passwordHash' | 'salt'>[] = [];
    const base = { phone: '', sessionVersion: 1, createdAt: new Date().toISOString(), addresses: [], notifications: { ...DEFAULT_NOTIFICATIONS }, preferences: { ...DEFAULT_PREFERENCES } };
    if (!existing.has(DEMO_BUYER.email)) {
      wanted.push({
        ...base,
        ...DEMO_BUYER,
        phone: '',
        role: 'buyer',
        addresses: [{ id: 'demo-home', label: 'Home', fullName: DEMO_BUYER.name, phone: '', region: 'Greater Accra', city: 'East Legon', street: '1 Demo Street', gps: 'GA-000-0000', isDefault: true }],
      });
    }
    for (const s of SELLERS) {
      const email = demoSellerEmail(s.id);
      if (!existing.has(email)) wanted.push({ ...base, email, name: s.owner, role: 'seller', sellerId: s.id });
    }
    if (!wanted.length) return;
    const created = await Promise.all(
      wanted.map(async (a) => {
        const salt = randomHex();
        return { ...a, salt, passwordHash: await pbkdf2(a.role === 'buyer' ? DEMO_PASSWORD.buyer : DEMO_PASSWORD.seller, salt) } as Account;
      }),
    );
    this.accounts.update((list) => [...list, ...created.filter((c) => !list.some((a) => a.email === c.email))]);
  }
}
