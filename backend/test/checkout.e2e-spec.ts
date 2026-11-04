import { randomUUID } from 'node:crypto';
import { addToCart, address, api, bearer, createListing, createTestApp, placeOrder, registerBuyer, registerSeller, Session, stockOf, TestApp } from './utils/harness';

describe('Cart, checkout and fulfilment', () => {
  let t: TestApp;
  let seller: Session;
  beforeAll(async () => {
    t = await createTestApp();
    seller = await registerSeller(t);
  });
  afterAll(() => t.close());

  describe('cart', () => {
    it('adds items with size and colour, merges quantities and computes totals on the server', async () => {
      const p = await createListing(t, seller, { price: 99.5, sizes: [{ label: 'S', stock: 3 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1).then((r) => expect(r.status).toBe(201));
      const res = await addToCart(t, b, p.id, 'S', 1);
      expect(res.body.data).toMatchObject({ count: 2, subtotal: 199, discount: 0, problems: 0 });
      expect(res.body.data.items[0]).toMatchObject({ productId: p.id, size: 'S', color: 'Pink', qty: 2, available: 3, unitPrice: 99.5, lineTotal: 199 });
    });

    it('refuses more than the available stock, unknown sizes/colours and unavailable listings', async () => {
      const p = await createListing(t, seller, { sizes: [{ label: 'M', stock: 1 }] });
      const b = await registerBuyer(t);
      expect((await addToCart(t, b, p.id, 'M', 2)).body.error.code).toBe('INSUFFICIENT_STOCK');
      await addToCart(t, b, p.id, 'M', 1).then((r) => expect(r.status).toBe(201));
      const again = await addToCart(t, b, p.id, 'M', 1);
      expect(again.status).toBe(422);
      expect(again.body.error.message).toMatch(/one-of-a-kind/);
      expect((await addToCart(t, b, p.id, 'XS', 1)).body.error.code).toBe('SIZE_INVALID');
      expect((await addToCart(t, b, p.id, 'M', 1, 'Green')).body.error.code).toBe('COLOR_INVALID');
      expect((await addToCart(t, b, 'no-such-product', 'M', 1)).status).toBe(404);
    });

    it('is only for buyers', async () => {
      const p = await createListing(t, seller);
      const res = await addToCart(t, seller, p.id);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/buyer accounts/);
    });

    it('merges a guest bag after sign-in, skipping lines that are invalid or sold out', async () => {
      const p = await createListing(t, seller, { sizes: [{ label: 'S', stock: 1 }] });
      const b = await registerBuyer(t);
      const res = await t.http().post(api('/cart/merge')).set(bearer(b.token)).send({ items: [{ productId: p.id, size: 'S', color: 'Pink', qty: 3 }, { productId: 'gone-item', size: 'S', color: 'Pink', qty: 1 }] }).expect(201);
      expect(res.body.data.items).toHaveLength(1);
      expect(res.body.data.items[0].qty).toBe(1); // clamped to stock
      expect(res.body.data.skipped).toBe(1);
    });

    it('applies promo codes only when they qualify', async () => {
      const p = await createListing(t, seller, { price: 300, sizes: [{ label: 'S', stock: 5 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      expect((await t.http().post(api('/cart/promo')).set(bearer(b.token)).send({ code: 'NOPE' }).expect(400)).body.error.code).toBe('PROMO_INVALID');
      expect((await t.http().post(api('/cart/promo')).set(bearer(b.token)).send({ code: 'welcome15' }).expect(400)).body.error.code).toBe('PROMO_MIN_SUBTOTAL');
      const ok = await t.http().post(api('/cart/promo')).set(bearer(b.token)).send({ code: 'thrift10' }).expect(201);
      expect(ok.body.data).toMatchObject({ subtotal: 300, discount: 30, promoCode: 'THRIFT10' });
    });
  });

  describe('checkout', () => {
    it('quotes totals with free standard delivery over GH₵500 and regional express', async () => {
      const p = await createListing(t, seller, { price: 250, sizes: [{ label: 'S', stock: 5 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      const q1 = await t.http().post(api('/checkout/quote')).set(bearer(b.token)).send({ shippingMethod: 'standard', region: 'Volta' }).expect(200);
      expect(q1.body.data).toMatchObject({ subtotal: 250, shipping: 35, total: 285 });
      await addToCart(t, b, p.id, 'S', 1);
      const q2 = await t.http().post(api('/checkout/quote')).set(bearer(b.token)).send({ shippingMethod: 'standard', region: 'Volta' }).expect(200);
      expect(q2.body.data).toMatchObject({ subtotal: 500, shipping: 0, total: 500 });
      const ex = await t.http().post(api('/checkout/quote')).set(bearer(b.token)).send({ shippingMethod: 'express', region: 'Volta' }).expect(400);
      expect(ex.body.error.code).toBe('SHIPPING_UNAVAILABLE');
    });

    it('places a cash-on-delivery order: stock reserved, bag emptied, prices snapshotted, sellers notified', async () => {
      const p = await createListing(t, seller, { price: 180, sizes: [{ label: 'S', stock: 3 }, { label: 'M', stock: 1 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 2);
      const res = await placeOrder(t, b, { saveAddress: true }).expect(201);
      const order = res.body.data.order;
      expect(order).toMatchObject({ status: 'confirmed', subtotal: 360, shipping: 35, total: 395, payment: { method: 'cod', status: 'pending', summary: 'Cash on delivery' } });
      expect(order.id).toMatch(/^TW-\d{2}[A-Z0-9]{8}$/);
      expect(order.lines[0]).toMatchObject({ productId: p.id, size: 'S', qty: 2, price: 180 });
      expect(order.shipments).toEqual([expect.objectContaining({ sellerId: seller.user.sellerId, status: 'processing' })]);
      expect(res.body.data.payment).toBeUndefined();
      expect(await stockOf(t.prisma, p.id, 'S')).toBe(1);
      expect((await t.prisma.product.findUniqueOrThrow({ where: { id: p.id } })).totalStock).toBe(2);
      expect((await t.http().get(api('/cart')).set(bearer(b.token))).body.data.count).toBe(0);
      expect((await t.http().get(api('/users/me/addresses')).set(bearer(b.token))).body.data).toHaveLength(1);
      // Price changes after purchase don't rewrite history.
      await t.http().patch(api(`/products/${p.id}`)).set(bearer(seller.token)).send({ price: 999 }).expect(200);
      expect((await t.http().get(api(`/orders/${order.id}`)).set(bearer(b.token))).body.data.lines[0].price).toBe(180);
      // The seller sees it.
      const sellerView = await t.http().get(api('/sellers/me/orders')).set(bearer(seller.token)).expect(200);
      expect(sellerView.body.data.map((o: { id: string }) => o.id)).toContain(order.id);
      const notif = await t.http().get(api('/notifications')).set(bearer(seller.token)).expect(200);
      expect(notif.body.data.some((n: { title: string }) => n.title === `New order ${order.id}`)).toBe(true);
    });

    it('never trusts client-side totals: extra fields are rejected and a stale expected total stops checkout', async () => {
      const p = await createListing(t, seller, { price: 100 });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      await placeOrder(t, b, { total: 1 }).expect(400);
      const stale = await placeOrder(t, b, { expectedTotal: 1 }).expect(409);
      expect(stale.body.error).toMatchObject({ code: 'PRICE_CHANGED' });
      expect(await stockOf(t.prisma, p.id, 'S')).toBe(2); // rolled back
      await placeOrder(t, b, { expectedTotal: 135 }).expect(201);
    });

    it('is idempotent: resubmitting with the same key returns the same order', async () => {
      const p = await createListing(t, seller);
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      const key = randomUUID();
      const [a, c] = await Promise.all([placeOrder(t, b, { idempotencyKey: key }), placeOrder(t, b, { idempotencyKey: key })]);
      const ids = [a, c].filter((r) => r.status === 201).map((r) => r.body.data.order.id);
      expect(new Set(ids).size).toBe(1);
      expect(await t.prisma.order.count({ where: { buyerId: b.user.id } })).toBe(1);
      expect(await stockOf(t.prisma, p.id, 'S')).toBe(1);
    });

    it('fails cleanly when stock ran out after the item was bagged', async () => {
      const p = await createListing(t, seller, { sizes: [{ label: 'S', stock: 1 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      await t.prisma.productVariant.updateMany({ where: { productId: p.id }, data: { stock: 0 } });
      const res = await placeOrder(t, b).expect(422);
      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(res.body.error.details[0]).toMatchObject({ field: `${p.id}|S` });
      expect(await t.prisma.order.count({ where: { buyerId: b.user.id } })).toBe(0);
      const cart = await t.http().get(api('/cart')).set(bearer(b.token)).expect(200);
      expect(cart.body.data.items[0].problem).toBe('sold-out');
    });

    it('sells the last unit exactly once when shoppers race for it', async () => {
      const p = await createListing(t, seller, { sizes: [{ label: 'S', stock: 1 }] });
      const buyers = await Promise.all(Array.from({ length: 6 }, () => registerBuyer(t)));
      for (const b of buyers) await addToCart(t, b, p.id, 'S', 1);
      const results = await Promise.all(buyers.map((b) => placeOrder(t, b)));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(results.filter((r) => r.status === 422).every((r) => r.body.error.code === 'INSUFFICIENT_STOCK')).toBe(true);
      expect(await stockOf(t.prisma, p.id, 'S')).toBe(0);
    });

    it('applies and records promo redemptions within their limits', async () => {
      const code = `ONCE${Date.now().toString(36).toUpperCase()}`;
      await t.prisma.promotion.create({ data: { code, description: 'One use', type: 'fixed', value: 2000, perUserLimit: 1 } });
      const p = await createListing(t, seller, { price: 100, sizes: [{ label: 'S', stock: 5 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 1);
      await t.http().post(api('/cart/promo')).set(bearer(b.token)).send({ code }).expect(201);
      const o = await placeOrder(t, b).expect(201);
      expect(o.body.data.order).toMatchObject({ subtotal: 100, discount: 20, total: 115, promo: code });
      await addToCart(t, b, p.id, 'S', 1);
      expect((await t.http().post(api('/cart/promo')).set(bearer(b.token)).send({ code }).expect(400)).body.error.code).toBe('PROMO_USED');
    });

    it('blocks sellers and empty bags', async () => {
      await placeOrder(t, seller).expect(403);
      const b = await registerBuyer(t);
      expect((await placeOrder(t, b).expect(422)).body.error.code).toBe('CART_EMPTY');
    });
  });

  describe('order management', () => {
    async function orderOne(b: Session, stock = 2) {
      const p = await createListing(t, seller, { sizes: [{ label: 'S', stock }] });
      await addToCart(t, b, p.id, 'S', 1);
      const res = await placeOrder(t, b).expect(201);
      return { product: p, order: res.body.data.order as { id: string } };
    }

    it('buyers only see their own orders', async () => {
      const b = await registerBuyer(t);
      const { order } = await orderOne(b);
      const other = await registerBuyer(t);
      await t.http().get(api(`/orders/${order.id}`)).set(bearer(other.token)).expect(404);
      await t.http().post(api(`/orders/${order.id}/cancel`)).set(bearer(other.token)).send({}).expect(404);
      expect((await t.http().get(api('/orders')).set(bearer(other.token))).body.data).toHaveLength(0);
      expect((await t.http().get(api('/orders')).set(bearer(b.token))).body.data).toHaveLength(1);
    });

    it('sellers only see their own lines and never the buyer email or order totals', async () => {
      const b = await registerBuyer(t);
      const other = await registerSeller(t);
      const mine = await createListing(t, seller);
      const theirs = await createListing(t, other);
      await addToCart(t, b, mine.id);
      await addToCart(t, b, theirs.id);
      const o = (await placeOrder(t, b).expect(201)).body.data.order;
      const view = (await t.http().get(api(`/sellers/me/orders/${o.id}`)).set(bearer(seller.token)).expect(200)).body.data;
      expect(view.lines.map((l: { productId: string }) => l.productId)).toEqual([mine.id]);
      expect(JSON.stringify(view)).not.toContain(b.user.email);
      expect(view.total).toBeUndefined();
      const outsider = await registerSeller(t);
      await t.http().get(api(`/sellers/me/orders/${o.id}`)).set(bearer(outsider.token)).expect(404);
    });

    it('cancelling before dispatch restocks and voids payment', async () => {
      const b = await registerBuyer(t);
      const { product, order } = await orderOne(b, 1);
      expect(await stockOf(t.prisma, product.id, 'S')).toBe(0);
      const res = await t.http().post(api(`/orders/${order.id}/cancel`)).set(bearer(b.token)).send({ reason: 'Changed my mind' }).expect(200);
      expect(res.body.data).toMatchObject({ status: 'cancelled', payment: { status: 'voided' }, canCancel: false });
      expect(res.body.data.shipments[0].status).toBe('cancelled');
      expect(await stockOf(t.prisma, product.id, 'S')).toBe(1);
      await t.http().post(api(`/orders/${order.id}/cancel`)).set(bearer(b.token)).send({}).expect(409);
    });

    it('moves shipments through permitted transitions only; delivery completes a COD order as paid', async () => {
      const b = await registerBuyer(t);
      const { order } = await orderOne(b);
      const advance = (body: object = {}) => t.http().post(api(`/sellers/me/orders/${order.id}/advance`)).set(bearer(seller.token)).send(body);
      expect((await advance({ status: 'delivered' }).expect(409)).body.error.code).toBe('TRANSITION_INVALID');
      const shipped = await advance({ trackingNumber: 'GHP-778899' }).expect(200);
      expect(shipped.body.data.shipment).toMatchObject({ status: 'shipped', trackingNumber: 'GHP-778899' });
      // Too late to cancel now.
      expect((await t.http().post(api(`/orders/${order.id}/cancel`)).set(bearer(b.token)).send({}).expect(409)).body.error.code).toBe('CANNOT_CANCEL');
      await advance({ status: 'out-for-delivery' }).expect(200);
      await advance().expect(200);
      expect((await advance().expect(409)).body.error.code).toBe('SHIPMENT_LOCKED');
      const final = (await t.http().get(api(`/orders/${order.id}`)).set(bearer(b.token)).expect(200)).body.data;
      expect(final).toMatchObject({ status: 'completed', payment: { status: 'paid' } });
      expect(final.shipments[0].events.map((e: { status: string }) => e.status)).toEqual(['processing', 'shipped', 'out-for-delivery', 'delivered']);
      const notes = (await t.http().get(api('/notifications')).set(bearer(b.token))).body.data.map((n: { type: string }) => n.type);
      expect(notes.filter((n: string) => n === 'shipping')).toHaveLength(3);
      // Another seller can't touch it.
      const outsider = await registerSeller(t);
      await t.http().post(api(`/sellers/me/orders/${order.id}/advance`)).set(bearer(outsider.token)).send({}).expect(404);
    });

    it('only buyers who bought an item can review it, once', async () => {
      const b = await registerBuyer(t);
      const { product } = await orderOne(b);
      const stranger = await registerBuyer(t);
      const review = { rating: 4, title: 'Lovely dress', body: 'Fits well and arrived quickly. Recommended.' };
      expect((await t.http().post(api(`/products/${product.id}/reviews`)).set(bearer(stranger.token)).send(review).expect(403)).body.error.code).toBe('NOT_PURCHASED');
      const r = await t.http().post(api(`/products/${product.id}/reviews`)).set(bearer(b.token)).send(review).expect(201);
      expect(r.body.data).toMatchObject({ verified: true, rating: 4, author: 'Test Buyer', size: 'S' });
      await t.http().post(api(`/products/${product.id}/reviews`)).set(bearer(b.token)).send(review).expect(409);
      const list = await t.http().get(api(`/products/${product.id}/reviews`)).expect(200);
      expect(list.body.meta.summary).toEqual({ average: 4, count: 1, distribution: [0, 0, 0, 1, 0] });
      expect((await t.http().get(api(`/products/${product.id}`))).body.data).toMatchObject({ rating: 4, reviewCount: 1 });
      await t.http().post(api(`/products/${product.id}/reviews`)).set(bearer(b.token)).send({ ...review, rating: 6 }).expect(400);
    });

    it('seller dashboard reports this shop’s sales only', async () => {
      const s = await registerSeller(t);
      const p = await createListing(t, s, { price: 210, sizes: [{ label: 'S', stock: 4 }] });
      const b = await registerBuyer(t);
      await addToCart(t, b, p.id, 'S', 2);
      await placeOrder(t, b).expect(201);
      const d = (await t.http().get(api('/sellers/me/dashboard')).set(bearer(s.token)).expect(200)).body.data;
      expect(d).toMatchObject({ revenue: 420, unitsSold: 2, orders: { toDispatch: 1, inTransit: 0, delivered: 0, cancelled: 0 } });
      expect(d.topProducts[0]).toMatchObject({ productId: p.id, units: 2, revenue: 420 });
      expect(d.salesByDay).toHaveLength(1);
      await t.http().get(api('/sellers/me/dashboard')).set(bearer(b.token)).expect(403);
    });
  });

  it('addresses belong to their owner', async () => {
    const a = await registerBuyer(t);
    const created = await t.http().post(api('/users/me/addresses')).set(bearer(a.token)).send(address).expect(201);
    expect(created.body.data.isDefault).toBe(true);
    const intruder = await registerBuyer(t);
    await t.http().patch(api(`/users/me/addresses/${created.body.data.id}`)).set(bearer(intruder.token)).send({ city: 'Hacked' }).expect(404);
    await t.http().delete(api(`/users/me/addresses/${created.body.data.id}`)).set(bearer(intruder.token)).expect(404);
    await placeOrder(t, intruder, { address: undefined, addressId: created.body.data.id }).expect(404);
    const bad = await t.http().post(api('/users/me/addresses')).set(bearer(a.token)).send({ ...address, phone: '12345', region: 'Lagos' }).expect(400);
    expect(bad.body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(['phone', 'region']);
  });
});
