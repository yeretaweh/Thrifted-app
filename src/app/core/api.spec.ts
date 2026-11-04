import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';
import { provideApiTesting, settle } from '../../testing/api-testing';
import { Api, ApiError, SessionStore } from './api';

describe('API client', () => {
  let http: HttpTestingController;
  let session: SessionStore;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideApiTesting() });
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(SessionStore);
  });

  it('sends the bearer token only to the API', async () => {
    session.token.set('t1');
    const client = TestBed.inject(HttpClient);
    void firstValueFrom(client.get('/api/v1/orders'));
    void firstValueFrom(client.get('https://cdn.example/x.json'));
    expect(http.expectOne('/api/v1/orders').request.headers.get('Authorization')).toBe('Bearer t1');
    expect(http.expectOne('https://cdn.example/x.json').request.headers.has('Authorization')).toBeFalse();
  });

  it('refreshes an expired access token once and retries the request', async () => {
    session.token.set('old');
    const pending = TestBed.inject(Api).get<{ ok: boolean }>('/orders');
    http.expectOne('/api/v1/orders').flush({ error: { status: 401, code: 'TOKEN_EXPIRED', message: 'expired' } }, { status: 401, statusText: 'Unauthorized' });
    await settle();
    http.expectOne('/api/v1/auth/refresh').flush({ data: { user: {}, accessToken: 'new', expiresIn: 900 } });
    await settle();
    const retry = http.expectOne('/api/v1/orders');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({ data: { ok: true } });
    expect(await pending).toEqual({ ok: true });
  });

  it('turns error envelopes into ApiError with the stable code', async () => {
    const pending = TestBed.inject(Api).post('/cart/items', {});
    http.expectOne('/api/v1/cart/items').flush({ error: { status: 422, code: 'INSUFFICIENT_STOCK', message: 'Only 1 left.' } }, { status: 422, statusText: 'Unprocessable' });
    await expectAsync(pending).toBeRejectedWith(jasmine.objectContaining({ status: 422, code: 'INSUFFICIENT_STOCK', message: 'Only 1 left.' }));
  });

  it('maps network failures to a friendly error', () => {
    const e = ApiError.from(new (class extends Error {})());
    expect(e.code).toBe('UNKNOWN');
  });
});
