import { TestBed } from '@angular/core/testing';
import { HttpTestingController } from '@angular/common/http/testing';
import { flushStartup, provideApiTesting, settle, user } from '../../testing/api-testing';
import { SessionStore } from '../core/api';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideApiTesting() });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify({ ignoreCancelled: true }));

  it('restores the session from the refresh cookie on start', async () => {
    const req = http.expectOne('/api/v1/auth/refresh');
    expect(req.request.withCredentials).toBeTrue();
    req.flush({ data: { user: user({ name: 'Ama' }), accessToken: 'abc', expiresIn: 900 } });
    await auth.ready;
    expect(auth.user()?.name).toBe('Ama');
    expect(TestBed.inject(SessionStore).token()).toBe('abc');
  });

  it('starts signed out when there is no valid refresh cookie', async () => {
    flushStartup(http, { user: null });
    await auth.ready;
    expect(auth.isLoggedIn()).toBeFalse();
  });

  it('signs in and keeps the access token in memory only', async () => {
    flushStartup(http);
    await auth.ready;
    const pending = auth.login('ama@test.local', 'DemoPassword123', false);
    const req = http.expectOne('/api/v1/auth/login');
    expect(req.request.body).toEqual({ email: 'ama@test.local', password: 'DemoPassword123', remember: false });
    req.flush({ data: { user: user(), accessToken: 'tok', expiresIn: 900 } });
    const r = await pending;
    expect(r.ok).toBeTrue();
    expect(auth.role()).toBe('buyer');
    expect(JSON.stringify(localStorage)).not.toContain('tok');
  });

  it('returns the API error message for bad credentials', async () => {
    flushStartup(http);
    await auth.ready;
    const pending = auth.login('ama@test.local', 'wrong');
    http.expectOne('/api/v1/auth/login').flush({ error: { status: 401, code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' } }, { status: 401, statusText: 'Unauthorized' });
    expect(await pending).toEqual({ ok: false, error: 'Incorrect email or password.', code: 'INVALID_CREDENTIALS' });
    expect(auth.isLoggedIn()).toBeFalse();
  });

  it('logout revokes the refresh token on the server and clears local state', async () => {
    flushStartup(http, { user: user() });
    await auth.ready;
    const pending = auth.logout();
    http.expectOne('/api/v1/auth/logout').flush(null, { status: 204, statusText: 'No Content' });
    await pending;
    expect(auth.user()).toBeNull();
    expect(TestBed.inject(SessionStore).token()).toBeNull();
  });

  it('only exposes the reset code when the API sends a development preview', async () => {
    flushStartup(http);
    await auth.ready;
    let pending = auth.requestPasswordReset('ama@test.local');
    http.expectOne('/api/v1/auth/forgot-password').flush({ data: { sent: true } }, { status: 202, statusText: 'Accepted' });
    expect(await pending).toEqual({ sent: true, code: undefined });
    pending = auth.requestPasswordReset('ama@test.local');
    http.expectOne('/api/v1/auth/forgot-password').flush({ data: { sent: true, devPreview: { code: '123456' } } }, { status: 202, statusText: 'Accepted' });
    expect((await pending).code).toBe('123456');
  });

  it('updates preferences optimistically and rolls back if the API refuses', async () => {
    flushStartup(http, { user: user() });
    await auth.ready;
    const pending = auth.updatePreferences({ hideSoldOut: true, preferredDepartment: 'tech' });
    expect(auth.user()!.preferences.hideSoldOut).toBeTrue();
    http.expectOne('/api/v1/users/me/preferences').flush({ error: { status: 400, code: 'VALIDATION_FAILED', message: 'Nope' } }, { status: 400, statusText: 'Bad Request' });
    await pending;
    await settle();
    expect(auth.user()!.preferences.hideSoldOut).toBeFalse();
  });
});
