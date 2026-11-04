import { HttpBackend, HttpClient, HttpErrorResponse, HttpInterceptorFn, HttpParams, HttpRequest } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { from, throwError } from 'rxjs';

/** All API calls go through the same origin; the dev server proxies /api to the backend (proxy.conf.json). */
export const API_BASE = '/api/v1';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  [extra: string]: unknown;
}

export interface Paged<T, M = PageMeta> {
  data: T[];
  meta: M;
}

/** A failed API call, carrying the backend's stable error `code` and user-safe `message`. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: { field?: string; message: string }[] = [],
  ) {
    super(message);
  }

  static from(err: unknown): ApiError {
    if (err instanceof ApiError) return err;
    if (err instanceof HttpErrorResponse) {
      const e = err.error?.error;
      if (e?.code) return new ApiError(err.status, e.code, e.message, e.details);
      if (err.status === 0) return new ApiError(0, 'NETWORK', 'We couldn’t reach Taweh. Check your connection and try again.');
      return new ApiError(err.status, 'HTTP_' + err.status, 'Something went wrong. Please try again.');
    }
    return new ApiError(0, 'UNKNOWN', err instanceof Error ? err.message : 'Something went wrong.');
  }
}

type Query = Record<string, string | number | boolean | (string | number)[] | null | undefined>;

function params(q?: Query): HttpParams {
  let p = new HttpParams();
  for (const [k, v] of Object.entries(q ?? {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length) p = p.set(k, v.join(','));
    } else p = p.set(k, String(v));
  }
  return p;
}

/** Thin promise-based wrapper that unwraps the `{ data }` envelope and normalises errors. */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  async get<T>(path: string, query?: Query): Promise<T> {
    return this.unwrap<T>(this.http.get<{ data: T }>(API_BASE + path, { params: params(query) }));
  }

  async page<T, M = PageMeta>(path: string, query?: Query): Promise<Paged<T, M>> {
    try {
      return await firstValueFrom(this.http.get<Paged<T, M>>(API_BASE + path, { params: params(query) }));
    } catch (err) {
      throw ApiError.from(err);
    }
  }

  post<T>(path: string, body: unknown = {}): Promise<T> {
    return this.unwrap<T>(this.http.post<{ data: T }>(API_BASE + path, body));
  }

  patch<T>(path: string, body: unknown): Promise<T> {
    return this.unwrap<T>(this.http.patch<{ data: T }>(API_BASE + path, body));
  }

  put<T>(path: string, body: unknown = {}): Promise<T> {
    return this.unwrap<T>(this.http.put<{ data: T }>(API_BASE + path, body));
  }

  delete<T = null>(path: string): Promise<T> {
    return this.unwrap<T>(this.http.delete<{ data: T }>(API_BASE + path));
  }

  private async unwrap<T>(obs: ReturnType<HttpClient['get']>): Promise<T> {
    try {
      const res = (await firstValueFrom(obs)) as { data: T } | null;
      return (res?.data ?? null) as T;
    } catch (err) {
      throw ApiError.from(err);
    }
  }
}

export interface SessionPayload<U> {
  user: U;
  accessToken: string;
  expiresIn: number;
}

/**
 * Holds the short-lived access token in memory (never in storage, so XSS
 * can't lift it from localStorage) and renews it with the httpOnly refresh
 * cookie. Uses a raw HttpBackend so refreshing never loops through the
 * interceptor.
 */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly raw = new HttpClient(inject(HttpBackend));
  readonly token = signal<string | null>(null);
  private refreshing: Promise<SessionPayload<unknown> | null> | null = null;
  /** Called with the fresh session after a background refresh (AuthService keeps its user in step). */
  onRefreshed: (s: SessionPayload<unknown> | null) => void = () => undefined;

  /** One refresh at a time per tab; concurrent 401s wait for the same promise. */
  refresh(): Promise<SessionPayload<unknown> | null> {
    this.refreshing ??= this.doRefresh().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  private async doRefresh(attempt = 0): Promise<SessionPayload<unknown> | null> {
    try {
      const res = await firstValueFrom(this.raw.post<{ data: SessionPayload<unknown> }>(`${API_BASE}/auth/refresh`, {}, { withCredentials: true }));
      this.token.set(res.data.accessToken);
      this.onRefreshed(res.data);
      return res.data;
    } catch (err) {
      // Another tab rotated the shared cookie a moment ago; the browser now holds the new one.
      if (ApiError.from(err).code === 'REFRESH_RACE' && attempt < 2) {
        await new Promise((r) => setTimeout(r, 300));
        return this.doRefresh(attempt + 1);
      }
      this.token.set(null);
      this.onRefreshed(null);
      return null;
    }
  }
}

const RETRYABLE = new Set(['TOKEN_EXPIRED', 'TOKEN_INVALID', 'TOKEN_REVOKED']);

/** Adds the bearer token, and on an expired-token 401 refreshes once and retries. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!req.url.startsWith(API_BASE)) return next(req);
  const session = inject(SessionStore);
  const withToken = (r: HttpRequest<unknown>, token: string | null) => (token ? r.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : r);
  const isAuthCall = /\/auth\/(login|register|refresh|logout)$/.test(req.url);
  return next(withToken(req, session.token())).pipe(
    catchError((err: unknown) => {
      const e = err instanceof HttpErrorResponse ? err.error?.error : null;
      if (isAuthCall || !(err instanceof HttpErrorResponse) || err.status !== 401 || !RETRYABLE.has(e?.code) || !session.token()) return throwError(() => err);
      return from(session.refresh()).pipe(switchMap((s) => (s ? next(withToken(req, s.accessToken)) : throwError(() => err))));
    }),
  );
};

/** Turns a data URL (from the in-browser image compressor) into an uploadable Blob. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body] = dataUrl.split(',');
  const mime = /data:([^;]+)/.exec(head)?.[1] ?? 'image/jpeg';
  const bytes = atob(body);
  const arr = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
