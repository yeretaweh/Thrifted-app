// Runs with a strict auth limit (must be set before the app module is imported).
process.env.TEST_AUTH_RATE_LIMIT_MAX = '3';
process.env.AUTH_RATE_LIMIT_MAX = '3';

import { api, createTestApp, TestApp } from './utils/harness';

describe('Rate limiting', () => {
  let t: TestApp;
  beforeAll(async () => (t = await createTestApp()));
  afterAll(() => t.close());

  it('throttles repeated login attempts from one client with 429', async () => {
    const attempt = () => t.http().post(api('/auth/login')).send({ email: 'nobody@test.local', password: 'WrongPassword123' });
    const statuses = [];
    for (let i = 0; i < 5; i++) statuses.push((await attempt()).status);
    expect(statuses.slice(0, 3)).toEqual([401, 401, 401]);
    expect(statuses[3]).toBe(429);
    const res = await attempt();
    expect(res.body.error.code).toBe('RATE_LIMITED');
    expect(res.headers['retry-after']).toBeDefined();
  });

  it('sends security headers and no framework fingerprint', async () => {
    const res = await t.http().get(api('/health/live')).expect(200);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-request-id']).toBeDefined();
  });

  it('only allows configured CORS origins', async () => {
    const ok = await t.http().options(api('/products')).set('Origin', 'http://localhost:4200').set('Access-Control-Request-Method', 'GET');
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:4200');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const bad = await t.http().options(api('/products')).set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('health endpoints report liveness and database readiness', async () => {
    expect((await t.http().get(api('/health/ready')).expect(200)).body).toMatchObject({ status: 'ok', database: { status: 'up' } });
  });
});
