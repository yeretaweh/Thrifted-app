import { TestBed } from '@angular/core/testing';
import { AuthService, DEMO_PASSWORD, demoSellerEmail } from './auth.service';
import { CartService } from './cart.service';
import { MessagesService } from './messages.service';
import { NotificationsService } from './notifications.service';
import { orderStatus, OrdersService } from './orders.service';
import { ProductService } from './product.service';

const address = { fullName: 'Test Buyer', phone: '0241234567', region: 'Greater Accra', city: 'Osu', street: '1 Test Street' };

describe('OrdersService (buyer ↔ seller)', () => {
  let auth: AuthService;
  let orders: OrdersService;
  let cart: CartService;
  let products: ProductService;

  beforeEach(async () => {
    localStorage.clear();
    sessionStorage.clear();
    TestBed.configureTestingModule({});
    auth = TestBed.inject(AuthService);
    orders = TestBed.inject(OrdersService);
    cart = TestBed.inject(CartService);
    products = TestBed.inject(ProductService);
    await auth.ready;
    await auth.register({ name: 'Test Buyer', email: 'buyer@test.dev', password: 'Placeholder123', role: 'buyer' });
  });

  function placeOrder(productId: string, size: string) {
    const p = products.findById(productId)!;
    expect(cart.add(p, size, p.colors[0].name).ok).toBeTrue();
    const result = orders.place({ email: 'ignored@test.dev', address, deliveryId: 'standard', payment: { method: 'momo', summary: 'MTN ••••4567' } });
    if (!result.ok) throw new Error(result.error);
    return result.order;
  }

  it('creates one shipment per seller and records the buyer email', () => {
    const order = placeOrder('iphone-15-128gb', '128GB');
    expect(order.email).toBe('buyer@test.dev');
    expect(order.shipments.map((s) => s.sellerId)).toEqual(['circle-tech-hub']);
    expect(order.payment.status).toBe('paid');
  });

  it('cancels before dispatch, refunds and restocks', () => {
    const before = products.stockFor(products.findById('iphone-15-128gb')!, '128GB');
    const order = placeOrder('iphone-15-128gb', '128GB');
    expect(products.stockFor(products.findById('iphone-15-128gb')!, '128GB')).toBe(before - 1);
    expect(orders.cancel(order.id, 'Changed my mind').ok).toBeTrue();
    const cancelled = orders.byId(order.id)!;
    expect(orderStatus(cancelled)).toBe('cancelled');
    expect(cancelled.payment.status).toBe('refunded');
    expect(products.stockFor(products.findById('iphone-15-128gb')!, '128GB')).toBe(before);
  });

  it('lets only the owning seller advance the shipment, and notifies the buyer', async () => {
    const order = placeOrder('iphone-15-128gb', '128GB');
    auth.logout();
    await auth.login(demoSellerEmail('sole-revival'), DEMO_PASSWORD.seller);
    expect(orders.advanceShipment(order.id).ok).withContext('other shop').toBeFalse();
    expect(orders.byId(order.id)).withContext('other shop cannot read the order').toBeUndefined();
    auth.logout();
    await auth.login(demoSellerEmail('circle-tech-hub'), DEMO_PASSWORD.seller);
    expect(orders.advanceShipment(order.id, 'TRK-1').ok).toBeTrue();
    auth.logout();
    await auth.login('buyer@test.dev', 'Placeholder123');
    expect(orders.cancel(order.id, '').ok).withContext('shipped orders cannot be cancelled').toBeFalse();
    expect(TestBed.inject(NotificationsService).mine().some((n) => n.title.startsWith('Shipped'))).toBeTrue();
  });

  it('keeps conversations private to their participants', async () => {
    const messages = TestBed.inject(MessagesService);
    const sent = messages.start('circle-tech-hub', 'Is this available?', { subject: 'iPhone 15' });
    expect(sent.ok).toBeTrue();
    const id = sent.ok ? sent.conversation.id : '';
    auth.logout();
    await auth.login(demoSellerEmail('sole-revival'), DEMO_PASSWORD.seller);
    expect(messages.byId(id)).toBeUndefined();
    auth.logout();
    await auth.login(demoSellerEmail('circle-tech-hub'), DEMO_PASSWORD.seller);
    expect(messages.unread()).toBe(1);
    expect(messages.send(id, 'Yes it is!').ok).toBeTrue();
  });
});
