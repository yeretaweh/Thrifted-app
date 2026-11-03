import { TestBed } from '@angular/core/testing';
import { AuthService } from './auth.service';
import { CartService } from './cart.service';
import { ProductService } from './product.service';

describe('CartService', () => {
  let cart: CartService;
  let products: ProductService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    cart = TestBed.inject(CartService);
    products = TestBed.inject(ProductService);
  });

  it('adds a variant line and totals it', () => {
    const p = products.findById('gildan-classic-crew-tee')!;
    expect(cart.add(p, 'M', 'Navy', 2).ok).toBeTrue();
    expect(cart.count()).toBe(2);
    expect(cart.subtotal()).toBe(p.price * 2);
  });

  it('keeps different colours of the same size as separate lines', () => {
    const p = products.findById('gildan-classic-crew-tee')!;
    cart.add(p, 'M', 'Navy');
    cart.add(p, 'M', 'Black');
    expect(cart.lines().length).toBe(2);
  });

  it('refuses sold-out sizes and quantities above stock', () => {
    const p = products.findById('champion-reverse-weave-hoodie')!;
    expect(cart.add(p, 'S', 'Grey').ok).toBeFalse(); // S has 0 stock
    expect(cart.add(p, 'L', 'Grey').ok).toBeTrue();
    expect(cart.add(p, 'L', 'Grey').ok).toBeFalse(); // only 1 L
  });

  it('clamps quantity changes to available stock', () => {
    const p = products.findById('gildan-classic-crew-tee')!;
    cart.add(p, 'S', 'White');
    const key = cart.lines()[0].key;
    cart.setQty(key, 99);
    expect(cart.lines()[0].qty).toBe(4);
    cart.setQty(key, 0);
    expect(cart.lines()[0].qty).toBe(1);
  });

  it('applies promo codes and enforces minimum spend', () => {
    const tee = products.findById('gildan-classic-crew-tee')!;
    cart.add(tee, 'M', 'White');
    expect(cart.applyPromo('nope').ok).toBeFalse();
    expect(cart.applyPromo('welcome15').ok).toBeFalse(); // below GH₵400
    expect(cart.applyPromo('thrift10').ok).toBeTrue();
    expect(cart.discount()).toBeCloseTo(tee.price * 0.1, 2);
  });

  it('keeps guest bags separate from signed-in bags', async () => {
    const auth = TestBed.inject(AuthService);
    const p = products.findById('gildan-classic-crew-tee')!;
    cart.add(p, 'M', 'Navy');
    await auth.register({ name: 'Test Buyer', email: 'buyer@test.dev', password: 'Placeholder123', role: 'buyer' });
    TestBed.flushEffects();
    expect(cart.count()).withContext('guest bag merges in on sign-in').toBe(1);
    auth.logout();
    TestBed.flushEffects();
    expect(cart.count()).withContext('guest bag was moved into the account').toBe(0);
  });

  it('does not let seller accounts buy', async () => {
    const auth = TestBed.inject(AuthService);
    await auth.register({ name: 'Shop Owner', email: 'shop@test.dev', password: 'Placeholder123', role: 'seller', shop: { name: 'Test Shop', location: 'Accra', specialty: 'Testing', focus: 'fashion' } });
    expect(cart.add(products.findById('gildan-classic-crew-tee')!, 'M', 'Navy').ok).toBeFalse();
  });

  it('persists the bag to localStorage', () => {
    const p = products.findById('gildan-classic-crew-tee')!;
    cart.add(p, 'M', 'Navy');
    TestBed.flushEffects();
    expect(localStorage.getItem('taweh_cart')).toContain('gildan-classic-crew-tee');
  });
});
