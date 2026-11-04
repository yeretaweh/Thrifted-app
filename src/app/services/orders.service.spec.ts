import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { flushStartup, provideApiTesting, settle, user } from '../../testing/api-testing';
import { AuthService } from './auth.service';
import { addBusinessDays, Order, orderStatus, OrdersService, paymentLabel } from './orders.service';

describe('OrdersService', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideApiTesting() });
    http = TestBed.inject(HttpTestingController);
  });

  it('places an order with an idempotency key and the total the shopper saw', async () => {
    const orders = TestBed.inject(OrdersService);
    flushStartup(http, { user: user() });
    await TestBed.inject(AuthService).ready;
    TestBed.tick();
    for (const r of http.match((req) => req.url.startsWith('/api/v1/orders') && req.method === 'GET')) r.flush({ data: [], meta: {} });
    const pending = orders.place({ addressId: 'a1', deliveryId: 'standard', paymentMethod: 'momo', idempotencyKey: 'k-1', expectedTotal: 135 });
    const req = http.expectOne((r) => r.url === '/api/v1/orders' && r.method === 'POST');
    expect(req.request.body).toEqual(jasmine.objectContaining({ addressId: 'a1', shippingMethod: 'standard', paymentMethod: 'momo', idempotencyKey: 'k-1', expectedTotal: 135 }));
    req.flush({ data: { order: { id: 'TW-26ABCDEFGH', status: 'pending-payment' }, payment: { reference: 'R', authorizationUrl: 'https://pay.example/R' } } }, { status: 201, statusText: 'Created' });
    const r = await pending;
    expect(r.ok && r.payment?.authorizationUrl).toBe('https://pay.example/R');
    await settle();
    expect(orders.mine()[0].id).toBe('TW-26ABCDEFGH');
  });

  it('derives the overall delivery status from the least advanced shipment', () => {
    const o = { status: 'confirmed', shipments: [{ status: 'delivered' }, { status: 'shipped' }] } as unknown as Order;
    expect(orderStatus(o)).toBe('shipped');
    expect(orderStatus({ ...o, status: 'cancelled' })).toBe('cancelled');
  });

  it('labels unpaid cash-on-delivery orders as pay on delivery', () => {
    expect(paymentLabel({ method: 'cod', status: 'pending' })).toBe('Pay on delivery');
    expect(paymentLabel({ method: 'momo', status: 'pending' })).toBe('Awaiting payment');
    expect(paymentLabel({ method: 'card', status: 'failed' })).toBe('Payment failed');
  });

  it('skips Sundays in delivery estimates', () => {
    expect(addBusinessDays(new Date('2026-11-07T12:00:00'), 1).getDay()).toBe(1);
  });
});
