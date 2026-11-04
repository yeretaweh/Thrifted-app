import { createHmac } from 'node:crypto';
import { addToCart, api, bearer, createListing, createTestApp, placeOrder, registerBuyer, registerSeller, Session, stockOf, TestApp } from './utils/harness';

const SECRET = 'test-only-placeholder-webhook-secret';
const sign = (body: string) => createHmac('sha512', SECRET).update(body).digest('hex');

describe('Payments (sandbox gateway)', () => {
  let t: TestApp;
  let seller: Session;
  beforeAll(async () => {
    t = await createTestApp();
    seller = await registerSeller(t);
  });
  afterAll(() => t.close());

  async function momoOrder(stock = 2, price = 200) {
    const b = await registerBuyer(t);
    const p = await createListing(t, seller, { price, sizes: [{ label: 'S', stock }] });
    await addToCart(t, b, p.id, 'S', 1);
    const res = await placeOrder(t, b, { paymentMethod: 'momo' }).expect(201);
    return { buyer: b, product: p, order: res.body.data.order, payment: res.body.data.payment as { reference: string; authorizationUrl: string } };
  }

  /** Drive the sandbox's hosted page like a shopper would. */
  async function completeOnHostedPage(authorizationUrl: string, outcome: 'success' | 'failed') {
    const u = new URL(authorizationUrl);
    const page = await t.http().get(u.pathname + u.search).expect(200);
    expect(page.text).toContain('SANDBOX — no real money moves');
    return t.http().post(u.pathname + u.search).type('form').send({ outcome, detail: 'mtn' }).expect(303);
  }

  it('holds stock for an unpaid Mobile Money order and returns a hosted checkout URL', async () => {
    const { order, payment, product } = await momoOrder(1);
    expect(order).toMatchObject({ status: 'pending-payment', canPay: true, payment: { method: 'momo', status: 'pending' } });
    expect(payment.authorizationUrl).toMatch(/\/api\/v1\/payments\/sandbox\/checkout\/TW-/);
    expect(await stockOf(t.prisma, product.id, 'S')).toBe(0);
    // Sellers don't see unpaid orders.
    const sv = await t.http().get(api('/sellers/me/orders')).set(bearer(seller.token)).expect(200);
    expect(sv.body.data.map((o: { id: string }) => o.id)).not.toContain(order.id);
  });

  it('confirms the order only after a signed webhook and provider verification', async () => {
    const { buyer, order, payment } = await momoOrder();
    const done = await completeOnHostedPage(payment.authorizationUrl, 'success');
    expect(done.headers.location).toBe(`http://localhost:4200/checkout/complete?order=${order.id}&reference=${payment.reference}`);
    const v = await t.http().get(api(`/payments/verify/${payment.reference}`)).set(bearer(buyer.token)).expect(200);
    expect(v.body.data).toMatchObject({ status: 'success', order: { status: 'confirmed', payment: { status: 'paid', summary: 'MTN MoMo ••••0000 (test)' } } });
    const sv = await t.http().get(api('/sellers/me/orders')).set(bearer(seller.token)).expect(200);
    expect(sv.body.data.map((o: { id: string }) => o.id)).toContain(order.id);
    const notes = (await t.http().get(api('/notifications')).set(bearer(buyer.token))).body.data;
    expect(notes.filter((n: { type: string }) => n.type === 'payment')).toHaveLength(1);
    expect(t.mail.outbox.some((m) => m.to === buyer.user.email && m.subject.includes(order.id))).toBe(true);
  });

  it('processes duplicate webhook deliveries exactly once', async () => {
    const { buyer, order, payment } = await momoOrder();
    // Gateway records the outcome, then "delivers" the same event three times.
    await t.prisma.sandboxTransaction.update({ where: { reference: payment.reference }, data: { status: 'success' } });
    const body = JSON.stringify({ event: 'charge.success', data: { id: `sbx_${payment.reference}`, reference: payment.reference, amount: 23500, currency: 'GHS' } });
    const results = await Promise.all([1, 2, 3].map(() => t.http().post(api('/payments/webhooks/sandbox')).set('x-sandbox-signature', sign(body)).set('Content-Type', 'application/json').send(body)));
    expect(results.every((r) => r.status === 200)).toBe(true);
    expect(results.filter((r) => r.body.duplicate).length).toBeGreaterThanOrEqual(1);
    expect(await t.prisma.paymentEvent.count({ where: { reference: payment.reference } })).toBe(1);
    const o = (await t.http().get(api(`/orders/${order.id}`)).set(bearer(buyer.token))).body.data;
    expect(o.payment.status).toBe('paid');
    const shop = await t.prisma.sellerProfile.findUniqueOrThrow({ where: { id: seller.user.sellerId! } });
    const confirmations = (await t.http().get(api('/notifications')).set(bearer(buyer.token))).body.data.filter((n: { title: string }) => n.title.startsWith('Payment received'));
    expect(confirmations).toHaveLength(1);
    expect(shop.salesCount).toBeGreaterThan(0);
  });

  it('rejects webhooks with a missing or wrong signature', async () => {
    const body = JSON.stringify({ event: 'charge.success', data: { reference: 'TW-26XXXXXXXX-ABCDEF' } });
    expect((await t.http().post(api('/payments/webhooks/sandbox')).set('Content-Type', 'application/json').send(body).expect(401)).body.error.code).toBe('SIGNATURE_INVALID');
    await t.http().post(api('/payments/webhooks/sandbox')).set('x-sandbox-signature', 'ab'.repeat(64)).set('Content-Type', 'application/json').send(body).expect(401);
    // Signature over different bytes than were sent.
    await t.http().post(api('/payments/webhooks/sandbox')).set('x-sandbox-signature', sign(body + ' ')).set('Content-Type', 'application/json').send(body).expect(401);
    // The Paystack route is disabled while the sandbox is the active provider.
    await t.http().post(api('/payments/webhooks/paystack')).set('Content-Type', 'application/json').send(body).expect(404);
  });

  it('does not mark an order paid from a forged or mismatched result', async () => {
    const { buyer, order, payment } = await momoOrder();
    // A validly signed webhook still triggers verification with the gateway; the gateway says "pending".
    const body = JSON.stringify({ event: 'charge.success', data: { id: 'forged-1', reference: payment.reference, amount: 23500, currency: 'GHS' } });
    await t.http().post(api('/payments/webhooks/sandbox')).set('x-sandbox-signature', sign(body)).set('Content-Type', 'application/json').send(body).expect(200);
    expect((await t.http().get(api(`/orders/${order.id}`)).set(bearer(buyer.token))).body.data.payment.status).toBe('pending');
    // The gateway reports success but for a different amount.
    await t.prisma.sandboxTransaction.update({ where: { reference: payment.reference }, data: { status: 'success', amountMinor: 100 } });
    const v = await t.http().get(api(`/payments/verify/${payment.reference}`)).set(bearer(buyer.token)).expect(200);
    expect(v.body.data).toMatchObject({ status: 'failed', message: 'Amount mismatch', order: { status: 'pending-payment' } });
  });

  it('a declined payment can be retried with a fresh reference', async () => {
    const { buyer, order, payment } = await momoOrder();
    await completeOnHostedPage(payment.authorizationUrl, 'failed');
    const v = await t.http().get(api(`/payments/verify/${payment.reference}`)).set(bearer(buyer.token)).expect(200);
    expect(v.body.data).toMatchObject({ status: 'failed', order: { status: 'pending-payment', canPay: true, payment: { status: 'failed' } } });
    const retry = await t.http().post(api(`/payments/orders/${order.id}/initialize`)).set(bearer(buyer.token)).expect(201);
    expect(retry.body.data.reference).not.toBe(payment.reference);
    await completeOnHostedPage(retry.body.data.authorizationUrl, 'success');
    expect((await t.http().get(api(`/orders/${order.id}`)).set(bearer(buyer.token))).body.data.status).toBe('confirmed');
    // Can't pay twice.
    expect((await t.http().post(api(`/payments/orders/${order.id}/initialize`)).set(bearer(buyer.token)).expect(409)).body.error.code).toBe('ORDER_NOT_PAYABLE');
  });

  it('only the buyer can verify or pay for their order', async () => {
    const { order, payment } = await momoOrder();
    const other = await registerBuyer(t);
    await t.http().get(api(`/payments/verify/${payment.reference}`)).set(bearer(other.token)).expect(404);
    await t.http().post(api(`/payments/orders/${order.id}/initialize`)).set(bearer(other.token)).expect(404);
  });

  it('releases stock when the reservation expires unpaid', async () => {
    const { buyer, order, product } = await momoOrder(1);
    const { ReservationsJob } = await import('../src/modules/orders/reservations.job');
    await t.prisma.order.update({ where: { number: order.id }, data: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    expect(await t.app.get(ReservationsJob).sweep()).toBeGreaterThanOrEqual(1);
    const o = (await t.http().get(api(`/orders/${order.id}`)).set(bearer(buyer.token))).body.data;
    expect(o).toMatchObject({ status: 'cancelled', canPay: false, payment: { status: 'voided' } });
    expect(await stockOf(t.prisma, product.id, 'S')).toBe(1);
  });

  it('a payment that lands after expiry reinstates the order if stock remains, otherwise refunds', async () => {
    const { ReservationsJob } = await import('../src/modules/orders/reservations.job');
    // Reinstated.
    const a = await momoOrder(3);
    await t.prisma.order.update({ where: { number: a.order.id }, data: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    await t.prisma.sandboxTransaction.update({ where: { reference: a.payment.reference }, data: { status: 'pending' } });
    await t.app.get(ReservationsJob).sweep();
    expect((await t.http().get(api(`/orders/${a.order.id}`)).set(bearer(a.buyer.token))).body.data.status).toBe('cancelled');
    await t.prisma.sandboxTransaction.update({ where: { reference: a.payment.reference }, data: { status: 'success' } });
    const va = await t.http().get(api(`/payments/verify/${a.payment.reference}`)).set(bearer(a.buyer.token)).expect(200);
    expect(va.body.data.order).toMatchObject({ status: 'confirmed', payment: { status: 'paid' } });

    // Stock gone in the meantime → automatic refund.
    const b = await momoOrder(1);
    await t.prisma.order.update({ where: { number: b.order.id }, data: { reservationExpiresAt: new Date(Date.now() - 1000) } });
    await t.app.get(ReservationsJob).sweep();
    await t.prisma.productVariant.updateMany({ where: { productId: b.product.id }, data: { stock: 0 } });
    await t.prisma.sandboxTransaction.update({ where: { reference: b.payment.reference }, data: { status: 'success' } });
    await t.http().get(api(`/payments/verify/${b.payment.reference}`)).set(bearer(b.buyer.token)).expect(200);
    const refunds = await t.prisma.refund.findMany({ where: { payment: { reference: b.payment.reference } } });
    expect(refunds).toEqual([expect.objectContaining({ status: 'processed' })]);
    expect((await t.prisma.sandboxTransaction.findUniqueOrThrow({ where: { reference: b.payment.reference } })).status).toBe('refunded');
  });

  it('cancelling a paid order refunds it through the gateway', async () => {
    const { buyer, order, payment, product } = await momoOrder(1);
    await completeOnHostedPage(payment.authorizationUrl, 'success');
    const res = await t.http().post(api(`/orders/${order.id}/cancel`)).set(bearer(buyer.token)).send({ reason: 'Ordered twice' }).expect(200);
    expect(res.body.data).toMatchObject({ status: 'cancelled', payment: { status: 'refunded' } });
    expect((await t.prisma.sandboxTransaction.findUniqueOrThrow({ where: { reference: payment.reference } })).status).toBe('refunded');
    expect(await stockOf(t.prisma, product.id, 'S')).toBe(1);
  });

  it('the hosted page never redirects off-site', async () => {
    const { payment } = await momoOrder();
    const u = new URL(payment.authorizationUrl);
    u.searchParams.set('callback', 'https://evil.example/steal');
    const res = await t.http().post(u.pathname + u.search).type('form').send({ outcome: 'success' }).expect(303);
    expect(res.headers.location).toMatch(/^http:\/\/localhost:4200\//);
  });
});
