import { TestBed } from '@angular/core/testing';
import { AuthService, DEMO_BUYER, DEMO_PASSWORD, demoSellerEmail } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({});
    auth = TestBed.inject(AuthService);
    await auth.ready;
  });

  it('registers, stores a salted hash (never the password) and signs in', async () => {
    const result = await auth.register({ name: 'Efua Test', email: 'Efua@Test.dev', password: 'Placeholder123', role: 'buyer' });
    expect(result.ok).toBeTrue();
    expect(auth.user()?.email).toBe('efua@test.dev');
    TestBed.flushEffects();
    const stored = localStorage.getItem('taweh_accounts')!;
    expect(stored).not.toContain('Placeholder123');
    expect(stored).toContain('"salt"');
  });

  it('rejects duplicate emails and wrong passwords', async () => {
    await auth.register({ name: 'A', email: 'a@test.dev', password: 'Placeholder123', role: 'buyer' });
    expect((await auth.register({ name: 'B', email: 'A@test.dev', password: 'Placeholder123', role: 'buyer' })).ok).toBeFalse();
    auth.logout();
    expect((await auth.login('a@test.dev', 'wrong-pass')).ok).toBeFalse();
    expect((await auth.login('a@test.dev', 'Placeholder123')).ok).toBeTrue();
  });

  it('creates a shop for seller sign-ups', async () => {
    await auth.register({ name: 'Kojo', email: 'kojo@test.dev', password: 'Placeholder123', role: 'seller', shop: { name: 'Kojo Kicks', location: 'Accra', specialty: 'Sneakers', focus: 'fashion' } });
    expect(auth.role()).toBe('seller');
    expect(auth.user()?.sellerId).toBe('kojo-kicks');
  });

  it('seeds demo buyer and seller accounts', async () => {
    expect((await auth.login(DEMO_BUYER.email, DEMO_PASSWORD.buyer)).ok).toBeTrue();
    expect(auth.role()).toBe('buyer');
    expect((await auth.login(demoSellerEmail('sole-revival'), DEMO_PASSWORD.seller)).ok).toBeTrue();
    expect(auth.user()?.sellerId).toBe('sole-revival');
  });

  it('resets a password with a valid, single-use code', async () => {
    await auth.register({ name: 'R', email: 'r@test.dev', password: 'Placeholder123', role: 'buyer' });
    auth.logout();
    const { code } = await auth.requestPasswordReset('r@test.dev');
    expect(code).toMatch(/^\d{6}$/);
    expect((await auth.resetPassword('r@test.dev', '000000' === code ? '111111' : '000000', 'NewPass123')).ok).toBeFalse();
    expect((await auth.resetPassword('r@test.dev', code!, 'NewPass123')).ok).toBeTrue();
    expect((await auth.resetPassword('r@test.dev', code!, 'Another123')).ok).withContext('code is single-use').toBeFalse();
    expect((await auth.login('r@test.dev', 'NewPass123')).ok).toBeTrue();
  });

  it('changing the password invalidates other sessions but keeps this one', async () => {
    await auth.register({ name: 'S', email: 's@test.dev', password: 'Placeholder123', role: 'buyer' });
    const otherDevice = localStorage.getItem('taweh_session');
    expect((await auth.changePassword('Placeholder123', 'Changed123')).ok).toBeTrue();
    expect(auth.isLoggedIn()).toBeTrue();
    TestBed.flushEffects();
    const accounts = JSON.parse(localStorage.getItem('taweh_accounts')!);
    const version = accounts.find((a: { email: string }) => a.email === 's@test.dev').sessionVersion;
    expect(JSON.parse(otherDevice!).version).toBeLessThan(version);
  });

  it('manages saved addresses with a single default', async () => {
    await auth.register({ name: 'D', email: 'd@test.dev', password: 'Placeholder123', role: 'buyer' });
    const base = { label: 'Home', fullName: 'D', phone: '0241234567', region: 'Greater Accra', city: 'Osu', street: '1 Test Street', isDefault: false };
    const first = auth.saveAddress(base);
    const second = auth.saveAddress({ ...base, label: 'Work', isDefault: true });
    expect(auth.user()!.addresses.filter((a) => a.isDefault).map((a) => a.id)).toEqual([second.id]);
    auth.deleteAddress(second.id);
    expect(auth.user()!.addresses.find((a) => a.id === first.id)?.isDefault).toBeTrue();
  });
});
