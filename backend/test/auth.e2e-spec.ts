import { JwtService } from '@nestjs/jwt';
import { api, bearer, createTestApp, login, registerBuyer, registerSeller, TestApp, uid } from './utils/harness';

describe('Authentication', () => {
  let t: TestApp;
  beforeAll(async () => (t = await createTestApp()));
  afterAll(() => t.close());

  describe('registration', () => {
    it('creates a buyer, returns an access token and sets an httpOnly refresh cookie', async () => {
      const email = `Ama.${uid()}@Test.Local`;
      const res = await t.http().post(api('/auth/register')).send({ name: 'Ama', email, password: 'Placeholder123', role: 'buyer', phone: '024 123 4567' }).expect(201);
      expect(res.body.data.user).toMatchObject({ email: email.toLowerCase(), role: 'buyer', phone: '0241234567', emailVerified: false });
      expect(res.body.data.accessToken).toEqual(expect.any(String));
      const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('taweh_rt='))!;
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Strict/i);
      expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
      // No secrets leak.
      expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|argon2|tokenVersion/);
    });

    it('creates a seller with a shop', async () => {
      const s = await registerSeller(t);
      expect(s.user.role).toBe('seller');
      expect(s.user.sellerId).toMatch(/^shop-/);
      const shop = await t.prisma.sellerProfile.findUniqueOrThrow({ where: { id: s.user.sellerId! } });
      expect(shop.userId).toBe(s.user.id);
    });

    it('rejects duplicate emails, weak passwords, admin self-registration and sellers without a shop', async () => {
      const b = await registerBuyer(t);
      await t.http().post(api('/auth/register')).send({ name: 'Dup', email: b.user.email, password: 'Placeholder123', role: 'buyer' }).expect(409);
      const weak = await t.http().post(api('/auth/register')).send({ name: 'Weak', email: `w-${uid()}@test.local`, password: 'password', role: 'buyer' }).expect(400);
      expect(weak.body.error.code).toBe('VALIDATION_FAILED');
      expect(weak.body.error.details[0].field).toBe('password');
      await t.http().post(api('/auth/register')).send({ name: 'Root', email: `r-${uid()}@test.local`, password: 'Placeholder123', role: 'admin' }).expect(400);
      await t.http().post(api('/auth/register')).send({ name: 'NoShop', email: `n-${uid()}@test.local`, password: 'Placeholder123', role: 'seller' }).expect(400);
    });

    it('rejects unknown fields (mass assignment) such as role escalation in nested data', async () => {
      const res = await t.http().post(api('/auth/register')).send({ name: 'X', email: `x-${uid()}@test.local`, password: 'Placeholder123', role: 'buyer', emailVerifiedAt: new Date() }).expect(400);
      expect(res.body.error.message).toMatch(/should not exist/);
    });
  });

  describe('login', () => {
    it('signs in with the right password and is case-insensitive on email', async () => {
      const b = await registerBuyer(t);
      const s = await login(t, b.user.email.toUpperCase(), b.password);
      expect(s.user.id).toBe(b.user.id);
    });

    it('returns the same 401 for a wrong password and an unknown email', async () => {
      const b = await registerBuyer(t);
      const wrong = await t.http().post(api('/auth/login')).send({ email: b.user.email, password: 'WrongPassword123' }).expect(401);
      const unknown = await t.http().post(api('/auth/login')).send({ email: `ghost-${uid()}@test.local`, password: 'WrongPassword123' }).expect(401);
      expect(wrong.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' });
      expect(unknown.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: 'Incorrect email or password.' });
    });
  });

  describe('access tokens', () => {
    it('protects routes', async () => {
      const res = await t.http().get(api('/auth/me')).expect(401);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
    });

    it('rejects expired, tampered and foreign-signed tokens', async () => {
      const b = await registerBuyer(t);
      const jwt = new JwtService({});
      const expired = jwt.sign({ sub: b.user.id, ver: 0, role: 'buyer' }, { secret: process.env.JWT_ACCESS_SECRET, expiresIn: -10 });
      expect((await t.http().get(api('/auth/me')).set(bearer(expired)).expect(401)).body.error.code).toBe('TOKEN_EXPIRED');
      const forged = jwt.sign({ sub: b.user.id, ver: 0, role: 'admin' }, { secret: 'not-the-real-placeholder' });
      expect((await t.http().get(api('/auth/me')).set(bearer(forged)).expect(401)).body.error.code).toBe('TOKEN_INVALID');
      const tampered = b.token.slice(0, -2) + (b.token.endsWith('A') ? 'BB' : 'AA');
      await t.http().get(api('/auth/me')).set(bearer(tampered)).expect(401);
      const none = jwt.sign({ sub: b.user.id, ver: 0, role: 'admin' }, { secret: process.env.JWT_ACCESS_SECRET, algorithm: 'HS512' });
      expect((await t.http().get(api('/auth/me')).set(bearer(none)).expect(401)).body.error.code).toBe('TOKEN_INVALID');
    });

    it('ignores a role claim in the token: the role always comes from the database', async () => {
      const b = await registerBuyer(t);
      const jwt = new JwtService({});
      const claimsAdmin = jwt.sign({ sub: b.user.id, ver: 0, role: 'admin' }, { secret: process.env.JWT_ACCESS_SECRET });
      await t.http().get(api('/admin/overview')).set(bearer(claimsAdmin)).expect(403);
    });
  });

  describe('refresh tokens', () => {
    it('rotates on every refresh and revokes the whole family when an old token is replayed', async () => {
      const b = await registerBuyer(t);
      const r1 = await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(200);
      const cookie2 = (r1.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('taweh_rt='))!.split(';')[0];
      expect(cookie2).not.toBe(b.cookie);
      expect(r1.body.data.accessToken).toEqual(expect.any(String));

      // Replay the first (rotated) token well after the race window.
      await t.prisma.refreshToken.updateMany({ where: { userId: b.user.id, revokedAt: { not: null } }, data: { revokedAt: new Date(Date.now() - 60_000) } });
      const replay = await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(401);
      expect(replay.body.error.code).toBe('REFRESH_REUSED');
      // The legitimate newer token was revoked too.
      await t.http().post(api('/auth/refresh')).set('Cookie', cookie2).expect(401);
    });

    it('treats an immediate second use of a rotated token as a harmless tab race', async () => {
      const b = await registerBuyer(t);
      await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(200);
      const race = await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(401);
      expect(race.body.error.code).toBe('REFRESH_RACE');
    });

    it('rejects cross-site refresh attempts', async () => {
      const b = await registerBuyer(t);
      const res = await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).set('Origin', 'https://evil.example').expect(403);
      expect(res.body.error.code).toBe('ORIGIN_FORBIDDEN');
    });

    it('logout revokes the refresh token', async () => {
      const b = await registerBuyer(t);
      await t.http().post(api('/auth/logout')).set('Cookie', b.cookie).expect(204);
      await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(401);
    });
  });

  describe('password reset', () => {
    it('emails a code, enforces attempts, resets the password and signs out every device', async () => {
      const b = await registerBuyer(t);
      const accepted = await t.http().post(api('/auth/forgot-password')).send({ email: b.user.email }).expect(202);
      expect(accepted.body.data).toEqual({ sent: true }); // no dev preview when disabled
      const email = t.mail.outbox.filter((m) => m.to === b.user.email).pop()!;
      const code = /code is (\d{6})/.exec(email.text)![1];

      const wrong = await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code: code === '000000' ? '111111' : '000000', password: 'newpass123' }).expect(400);
      expect(wrong.body.error.message).toMatch(/4 attempts left/);

      await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code, password: 'newpass123' }).expect(204);
      // Old sessions are dead: access token and refresh cookie.
      expect((await t.http().get(api('/auth/me')).set(bearer(b.token)).expect(401)).body.error.code).toBe('TOKEN_REVOKED');
      await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(401);
      // The code is single-use.
      await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code, password: 'OtherPassword123' }).expect(400);
      await t.http().post(api('/auth/login')).send({ email: b.user.email, password: b.password }).expect(401);
      await login(t, b.user.email, 'newpass123');
    });

    it('locks the code after 5 wrong attempts and does not reveal unknown emails', async () => {
      const b = await registerBuyer(t);
      await t.http().post(api('/auth/forgot-password')).send({ email: b.user.email }).expect(202);
      for (let i = 0; i < 5; i++) await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code: '999999', password: 'newpass123' });
      const code = /code is (\d{6})/.exec(t.mail.outbox.filter((m) => m.to === b.user.email).pop()!.text)![1];
      const locked = await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code, password: 'newpass123' }).expect(400);
      expect(locked.body.error.code).toBe('RESET_CODE_LOCKED');
      const ghost = await t.http().post(api('/auth/forgot-password')).send({ email: `ghost-${uid()}@test.local` }).expect(202);
      expect(ghost.body.data).toEqual({ sent: true });
    });

    it('rejects expired codes', async () => {
      const b = await registerBuyer(t);
      await t.http().post(api('/auth/forgot-password')).send({ email: b.user.email }).expect(202);
      const code = /code is (\d{6})/.exec(t.mail.outbox.filter((m) => m.to === b.user.email).pop()!.text)![1];
      await t.prisma.oneTimeToken.updateMany({ where: { userId: b.user.id, type: 'password_reset' }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const res = await t.http().post(api('/auth/reset-password')).send({ email: b.user.email, code, password: 'newpass123' }).expect(400);
      expect(res.body.error.code).toBe('RESET_CODE_EXPIRED');
    });
  });

  describe('change password and email verification', () => {
    it('change password keeps this device signed in and signs out the others', async () => {
      const b = await registerBuyer(t);
      const other = await login(t, b.user.email, b.password);
      const res = await t.http().post(api('/auth/change-password')).set(bearer(b.token)).send({ current: b.password, next: 'changed123' }).expect(200);
      await t.http().get(api('/auth/me')).set(bearer(res.body.data.accessToken)).expect(200);
      await t.http().get(api('/auth/me')).set(bearer(other.token)).expect(401);
      await t.http().post(api('/auth/change-password')).set(bearer(res.body.data.accessToken)).send({ current: 'wrong-one-1', next: 'changed456' }).expect(400);
    });

    it('verifies an email with the emailed link token', async () => {
      const b = await registerBuyer(t);
      const mail = t.mail.outbox.filter((m) => m.to === b.user.email && /Confirm/.test(m.subject)).pop()!;
      const token = decodeURIComponent(/token=([^\s]+)/.exec(mail.text)![1]);
      await t.http().post(api('/auth/verify-email')).send({ token: token.replace(/.$/, 'x') }).expect(400);
      await t.http().post(api('/auth/verify-email')).send({ token }).expect(200);
      const me = await t.http().get(api('/auth/me')).set(bearer(b.token)).expect(200);
      expect(me.body.data.emailVerified).toBe(true);
      await t.http().post(api('/auth/verify-email')).send({ token }).expect(400); // single use
    });
  });

  it('suspended accounts are locked out immediately', async () => {
    const b = await registerBuyer(t);
    await t.prisma.user.update({ where: { id: b.user.id }, data: { status: 'suspended' } });
    expect((await t.http().get(api('/auth/me')).set(bearer(b.token)).expect(403)).body.error.code).toBe('ACCOUNT_SUSPENDED');
    expect((await t.http().post(api('/auth/login')).send({ email: b.user.email, password: b.password }).expect(403)).body.error.code).toBe('ACCOUNT_SUSPENDED');
  });
});
