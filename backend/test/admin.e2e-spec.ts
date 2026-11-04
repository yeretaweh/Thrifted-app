import { addToCart, api, bearer, createListing, createTestApp, loginAdmin, placeOrder, registerBuyer, registerSeller, Session, TestApp } from './utils/harness';

describe('Administration', () => {
  let t: TestApp;
  let admin: Session;
  let seller: Session;
  beforeAll(async () => {
    t = await createTestApp();
    admin = await loginAdmin(t);
    seller = await registerSeller(t);
  });
  afterAll(() => t.close());

  it('is closed to buyers and sellers', async () => {
    const b = await registerBuyer(t);
    for (const path of ['/admin/overview', '/admin/users', '/admin/orders', '/admin/payments', '/admin/reports']) {
      await t.http().get(api(path)).set(bearer(b.token)).expect(403);
      await t.http().get(api(path)).set(bearer(seller.token)).expect(403);
      await t.http().get(api(path)).expect(401);
    }
    const overview = await t.http().get(api('/admin/overview')).set(bearer(admin.token)).expect(200);
    expect(overview.body.data).toHaveProperty('last30Days.gmv');
  });

  it('suspending a user signs them out everywhere immediately and is audited', async () => {
    const b = await registerBuyer(t);
    await t.http().patch(api(`/admin/users/${b.user.id}/status`)).set(bearer(admin.token)).send({ status: 'suspended', reason: 'Fraud' }).expect(200);
    await t.http().get(api('/auth/me')).set(bearer(b.token)).expect(401);
    await t.http().post(api('/auth/refresh')).set('Cookie', b.cookie).expect(401);
    const logs = await t.http().get(api('/admin/audit-logs')).set(bearer(admin.token)).expect(200);
    expect(logs.body.data[0]).toMatchObject({ action: 'user.suspend', entityId: b.user.id, metadata: { reason: 'Fraud' } });
    await t.http().patch(api(`/admin/users/${admin.user.id}/status`)).set(bearer(admin.token)).send({ status: 'suspended' }).expect(400);
  });

  it('a suspended seller’s listings disappear from the storefront', async () => {
    const s = await registerSeller(t);
    const p = await createListing(t, s);
    await t.http().get(api(`/products/${p.id}`)).expect(200);
    await t.http().patch(api(`/admin/users/${s.user.id}/status`)).set(bearer(admin.token)).send({ status: 'suspended' }).expect(200);
    await t.http().get(api(`/products/${p.id}`)).expect(404);
    await t.http().get(api(`/sellers/${s.user.sellerId}`)).expect(404);
  });

  it('moderates listings: removal hides it, clears it from bags and notifies the seller', async () => {
    const p = await createListing(t, seller);
    const b = await registerBuyer(t);
    await addToCart(t, b, p.id);
    await t.http().post(api(`/admin/products/${p.id}/moderate`)).set(bearer(admin.token)).send({ action: 'remove', note: 'Counterfeit' }).expect(200);
    await t.http().get(api(`/products/${p.id}`)).expect(404);
    expect((await t.http().get(api('/cart')).set(bearer(b.token))).body.data.count).toBe(0);
    const n = (await t.http().get(api('/notifications')).set(bearer(seller.token))).body.data[0];
    expect(n).toMatchObject({ type: 'product', body: 'Counterfeit' });
    // The seller can't simply re-activate it.
    await t.http().post(api(`/products/${p.id}/status`)).set(bearer(seller.token)).send({ status: 'active' }).expect(403);
    const restored = await t.http().post(api(`/admin/products/${p.id}/moderate`)).set(bearer(admin.token)).send({ action: 'restore' }).expect(200);
    expect(restored.body.data.status).toBe('paused');
  });

  it('cancels any undelivered order with restock, and lists transactions', async () => {
    const p = await createListing(t, seller, { sizes: [{ label: 'S', stock: 1 }] });
    const b = await registerBuyer(t);
    await addToCart(t, b, p.id);
    const o = (await placeOrder(t, b).expect(201)).body.data.order;
    await t.http().post(api(`/sellers/me/orders/${o.id}/advance`)).set(bearer(seller.token)).send({}).expect(200); // shipped: buyer can no longer cancel
    const res = await t.http().post(api(`/admin/orders/${o.id}/cancel`)).set(bearer(admin.token)).send({ reason: 'Seller could not fulfil' }).expect(200);
    expect(res.body.data.status).toBe('cancelled');
    const payments = await t.http().get(api('/admin/payments')).set(bearer(admin.token)).query({ provider: 'cod' }).expect(200);
    expect(payments.body.meta.totals).toBeDefined();
  });

  it('handles reports from users end to end', async () => {
    const b = await registerBuyer(t);
    const p = await createListing(t, seller);
    const r = await t.http().post(api('/reports')).set(bearer(b.token)).send({ targetType: 'product', targetId: p.id, reason: 'counterfeit', details: 'Logo looks off' }).expect(201);
    await t.http().post(api('/reports')).set(bearer(b.token)).send({ targetType: 'product', targetId: p.id, reason: 'counterfeit' }).expect(409);
    // Reporting something you can't see is refused.
    const strangerOrder = await t.http().post(api('/reports')).set(bearer(b.token)).send({ targetType: 'order', targetId: 'TW-26AAAAAAAA', reason: 'fraud' }).expect(404);
    expect(strangerOrder.body.error.code).toBe('NOT_FOUND');
    const open = await t.http().get(api('/admin/reports')).set(bearer(admin.token)).query({ status: 'open' }).expect(200);
    expect(open.body.data.map((x: { id: string }) => x.id)).toContain(r.body.data.id);
    await t.http().patch(api(`/admin/reports/${r.body.data.id}`)).set(bearer(admin.token)).send({ status: 'resolved', resolutionNote: 'Listing removed.' }).expect(200);
    const mine = await t.http().get(api('/reports/mine')).set(bearer(b.token)).expect(200);
    expect(mine.body.data[0]).toMatchObject({ status: 'resolved', resolutionNote: 'Listing removed.' });
  });

  it('manages promotions and categories', async () => {
    const code = `ADM${Date.now().toString(36).toUpperCase()}`;
    const promo = await t.http().post(api('/admin/promotions')).set(bearer(admin.token)).send({ code, description: 'Test 5 cedis off', type: 'fixed', value: 5, minSubtotal: 20 }).expect(201);
    expect(promo.body.data).toMatchObject({ code, value: 5, minSubtotal: 20, active: true });
    await t.http().post(api('/admin/promotions')).set(bearer(admin.token)).send({ code: `${code}X`, description: 'Bad', type: 'percent', value: 150 }).expect(400);
    const cat = await t.http().post(api('/admin/categories')).set(bearer(admin.token)).send({ department: 'tech', slug: `drones-${Date.now()}`, name: 'Drones' }).expect(201);
    await t.http().patch(api(`/admin/categories/${cat.body.data.id}`)).set(bearer(admin.token)).send({ active: false }).expect(200);
    await t.http().delete(api(`/admin/categories/${cat.body.data.id}`)).set(bearer(admin.token)).expect(204);
    const dresses = await t.prisma.category.findFirstOrThrow({ where: { department: 'women', slug: 'dresses' } });
    await createListing(t, seller); // dresses in use
    expect((await t.http().delete(api(`/admin/categories/${dresses.id}`)).set(bearer(admin.token)).expect(409)).body.error.code).toBe('CATEGORY_IN_USE');
  });

  it('verifies sellers', async () => {
    const s = await registerSeller(t);
    await t.http().patch(api(`/admin/sellers/${s.user.sellerId}/verification`)).set(bearer(admin.token)).send({ verified: true }).expect(200);
    expect((await t.http().get(api(`/sellers/${s.user.sellerId}`))).body.data.verified).toBe(true);
  });
});
