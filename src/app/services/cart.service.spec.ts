import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { flushStartup, product, provideApiTesting, settle, user } from '../../testing/api-testing';
import { AuthService } from './auth.service';
import { CartService } from './cart.service';
import { ProductService } from './product.service';

describe('CartService', () => {
  let http: HttpTestingController;
  const hoodie = product({ id: 'hoodie', price: 120, sizes: [{ label: 'M', stock: 1 }, { label: 'L', stock: 3 }] });

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: provideApiTesting() });
    http = TestBed.inject(HttpTestingController);
  });

  async function start(signedIn: boolean) {
    const cart = TestBed.inject(CartService);
    flushStartup(http, { user: signedIn ? user() : null, products: [hoodie] });
    await TestBed.inject(AuthService).ready;
    await TestBed.inject(ProductService).ready;
    TestBed.tick();
    await settle();
    return cart;
  }

  it('keeps a guest bag on the device and enforces stock', async () => {
    const cart = await start(false);
    const p = TestBed.inject(ProductService).findById('hoodie')!;
    expect((await cart.add(p, 'M', 'Grey')).ok).toBeTrue();
    const again = await cart.add(p, 'M', 'Grey');
    expect(again).toEqual({ ok: false, reason: 'This is a one-of-a-kind item and it is already in your bag.' });
    await cart.add(p, 'L', 'Grey', 2);
    expect(cart.count()).toBe(3);
    expect(cart.subtotal()).toBe(360);
    TestBed.tick(); // persisted signals write in an effect
    expect(JSON.parse(localStorage.getItem('taweh_cart')!)).toHaveSize(2);
  });

  it('asks guests to sign in for promo codes (they are validated server-side)', async () => {
    const cart = await start(false);
    expect(await cart.applyPromo('THRIFT10')).toEqual({ ok: false, reason: 'Sign in with a buyer account to use promo codes.' });
  });

  it('uses the server bag for buyers and merges the guest bag on sign-in', async () => {
    localStorage.setItem('taweh_cart', JSON.stringify([{ productId: 'hoodie', size: 'L', color: 'Grey', qty: 1 }]));
    const cart = await start(true);
    const merge = http.expectOne('/api/v1/cart/merge');
    expect(merge.request.body).toEqual({ items: [{ productId: 'hoodie', size: 'L', color: 'Grey', qty: 1 }] });
    merge.flush({ data: { items: [{ id: 'line-1', productId: 'hoodie', size: 'L', color: 'Grey', qty: 1, available: 3, unitPrice: 120, lineTotal: 120, product: hoodie }], count: 1, promo: null, subtotal: 120, discount: 0, savings: 0, problems: 0 } });
    await settle();
    expect(cart.lines()[0]).toEqual(jasmine.objectContaining({ key: 'line-1', qty: 1, available: 3 }));
    TestBed.tick();
    expect(localStorage.getItem('taweh_cart')).toBe('[]');

    const p = TestBed.inject(ProductService).findById('hoodie')!;
    const adding = cart.add(p, 'M', 'Grey');
    const add = http.expectOne('/api/v1/cart/items');
    expect(add.request.body).toEqual({ productId: 'hoodie', size: 'M', color: 'Grey', qty: 1 });
    add.flush({ error: { status: 422, code: 'INSUFFICIENT_STOCK', message: 'Only 1 available.' } }, { status: 422, statusText: 'Unprocessable' });
    expect(await adding).toEqual({ ok: false, reason: 'Only 1 available.' });
  });

  it('prices delivery from the server options, free over the threshold', async () => {
    const cart = await start(false);
    await settle();
    const standard = cart.deliveryOptions().find((d) => d.id === 'standard')!;
    expect(cart.deliveryPrice(standard, 499)).toBe(35);
    expect(cart.deliveryPrice(standard, 500)).toBe(0);
    expect(cart.freeDeliveryThreshold()).toBe(500);
  });
});
