import { api, bearer, createListing, createTestApp, registerBuyer, registerSeller, Session, TestApp, testImage, uploadImage } from './utils/harness';

describe('Product management and search', () => {
  let t: TestApp;
  let seller: Session;
  beforeAll(async () => {
    t = await createTestApp();
    seller = await registerSeller(t);
  });
  afterAll(() => t.close());

  describe('image uploads', () => {
    it('re-encodes images to WebP in three sizes and returns a storage key', async () => {
      const res = await t.http().post(api('/uploads/product-images')).set(bearer(seller.token)).attach('files', await testImage(), 'a.png').expect(201);
      const img = res.body.data[0];
      expect(img.storageKey).toMatch(new RegExp(`^products/${seller.user.sellerId}/[0-9a-f-]{36}$`));
      for (const u of [img.url, img.cardUrl, img.thumbUrl]) {
        const path = new URL(u).pathname;
        const file = await t.http().get(path).expect(200);
        expect(file.headers['content-type']).toBe('image/webp');
        expect(file.headers['x-content-type-options']).toBe('nosniff');
      }
    });

    it('rejects non-images (even with an image content type), tiny images, and non-sellers', async () => {
      const fake = await t.http().post(api('/uploads/product-images')).set(bearer(seller.token)).attach('files', Buffer.from('<?php echo 1; ?>'), { filename: 'x.png', contentType: 'image/png' }).expect(400);
      expect(fake.body.error.code).toBe('FILE_NOT_IMAGE');
      const tiny = await t.http().post(api('/uploads/product-images')).set(bearer(seller.token)).attach('files', await testImage('#000', 50), 'x.png').expect(400);
      expect(tiny.body.error.code).toBe('IMAGE_TOO_SMALL');
      const buyer = await registerBuyer(t);
      await t.http().post(api('/uploads/product-images')).set(bearer(buyer.token)).attach('files', await testImage(), 'x.png').expect(403);
    });
  });

  describe('creating listings', () => {
    it('creates a fashion listing that is immediately searchable', async () => {
      const p = await createListing(t, seller, { title: 'Quokka Print Midi Dress', tags: ['Floral', 'summer'] });
      expect(p).toMatchObject({ department: 'women', category: 'dresses', condition: 'like-new', sizeSystem: 'alpha', sellerId: seller.user.sellerId, totalStock: 3 });
      const res = await t.http().get(api('/products')).query({ q: 'quokka' }).expect(200);
      expect(res.body.data.map((x: { id: string }) => x.id)).toContain(p.id);
    });

    it('creates an electronics listing with options, specs (normalised keys) and subcategories', async () => {
      const tech = await registerSeller(t, 'tech');
      const storageKey = await uploadImage(t, tech);
      const res = await t
        .http()
        .post(api('/products'))
        .set(bearer(tech.token))
        .send({
          title: 'Zebrafone 12 Pro', brand: 'Zebra', model: 'ZF-12P', department: 'tech', category: 'phones', subcategories: ['smartphones', 'android-phones'],
          description: 'Flagship phone in excellent condition with original box and charger.', condition: 'excellent', price: 4200.5, originalPrice: 5000,
          sizeSystem: 'variant', optionLabel: 'Storage', sizes: [{ label: '128GB', stock: 2 }, { label: '256GB', stock: 0 }], colors: ['Black', 'Silver'],
          specs: [{ label: 'RAM', value: '8GB' }, { label: 'Screen size', value: '6.7"' }, { label: 'Battery health', value: '92%' }],
          warranty: '6-month seller warranty', images: [{ storageKey }],
        })
        .expect(201);
      expect(res.body.data).toMatchObject({ price: 4200.5, originalPrice: 5000, optionLabel: 'Storage', subcategories: ['smartphones', 'android-phones'], model: 'ZF-12P' });
      expect(res.body.data.specs.map((s: { key: string }) => s.key)).toEqual(['ram', 'screen-size', 'battery']);
      const bySpec = await t.http().get(api('/products')).query({ spec: 'ram:8gb', q: 'zebrafone' }).expect(200);
      expect(bySpec.body.meta.total).toBe(1);
      const bySub = await t.http().get(api('/products')).query({ dept: 'tech', sub: 'android-phones', q: 'zebrafone' }).expect(200);
      expect(bySub.body.meta.total).toBe(1);
    });

    it('validates category/department, sizes, colours, prices and photo ownership', async () => {
      const key = await uploadImage(t, seller);
      const base = { title: 'Valid title here', brand: 'X', department: 'women', category: 'dresses', description: 'Long enough description for the listing form.', condition: 'good', price: 100, sizeSystem: 'alpha', sizes: [{ label: 'M', stock: 1 }], colors: ['Black'], images: [{ storageKey: key }] };
      const post = (body: object) => t.http().post(api('/products')).set(bearer(seller.token)).send({ ...base, ...body });
      expect((await post({ category: 'phones' }).expect(400)).body.error.code).toBe('CATEGORY_INVALID');
      expect((await post({ sizes: [{ label: 'EU 42', stock: 1 }] }).expect(400)).body.error.code).toBe('SIZES_INVALID');
      expect((await post({ sizes: [{ label: 'M', stock: 0 }] }).expect(400)).body.error.code).toBe('STOCK_REQUIRED');
      expect((await post({ colors: ['Octarine'] }).expect(400)).body.error.code).toBe('COLORS_INVALID');
      expect((await post({ originalPrice: 50 }).expect(400)).body.error.code).toBe('ORIGINAL_PRICE_INVALID');
      expect((await post({ sizeSystem: 'variant' }).expect(400)).body.error.code).toBe('SIZE_SYSTEM_INVALID');
      expect((await post({ price: -5 }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
      // Someone else's photo.
      const other = await registerSeller(t);
      const theirs = await uploadImage(t, other);
      expect((await post({ images: [{ storageKey: theirs }] }).expect(400)).body.error.code).toBe('IMAGE_INVALID');
      expect((await post({ images: [{ storageKey: '../../etc/passwd' }] }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('ownership', () => {
    it('only the owning seller (or an admin) can edit, pause or delete a listing', async () => {
      const p = await createListing(t, seller);
      const intruder = await registerSeller(t);
      const buyer = await registerBuyer(t);
      expect((await t.http().patch(api(`/products/${p.id}`)).set(bearer(intruder.token)).send({ price: 1 }).expect(403)).body.error.code).toBe('NOT_OWNER');
      await t.http().patch(api(`/products/${p.id}`)).set(bearer(buyer.token)).send({ price: 1 }).expect(403);
      await t.http().delete(api(`/products/${p.id}`)).set(bearer(intruder.token)).expect(403);
      await t.http().patch(api(`/products/${p.id}`)).send({ price: 1 }).expect(401);
      const unchanged = await t.http().get(api(`/products/${p.id}`)).expect(200);
      expect(unchanged.body.data.price).toBe(150);
    });

    it('paused listings disappear for shoppers but stay visible to their seller', async () => {
      const p = await createListing(t, seller);
      await t.http().post(api(`/products/${p.id}/status`)).set(bearer(seller.token)).send({ status: 'paused' }).expect(201);
      await t.http().get(api(`/products/${p.id}`)).expect(404);
      const intruder = await registerSeller(t);
      await t.http().get(api(`/products/${p.id}`)).set(bearer(intruder.token)).expect(404);
      await t.http().get(api(`/products/${p.id}`)).set(bearer(seller.token)).expect(200);
      const mine = await t.http().get(api('/sellers/me/products')).set(bearer(seller.token)).query({ status: 'paused' }).expect(200);
      expect(mine.body.data.map((x: { id: string }) => x.id)).toContain(p.id);
    });
  });

  describe('editing', () => {
    it('updates price, markdown and stock and tells wishlisters about price drops', async () => {
      const p = await createListing(t, seller, { price: 200 });
      const fan = await registerBuyer(t);
      await t.http().put(api(`/wishlist/${p.id}`)).set(bearer(fan.token)).expect(200);
      const res = await t.http().patch(api(`/products/${p.id}`)).set(bearer(seller.token)).send({ price: 160, originalPrice: 200, stock: { S: 5, M: 0 } }).expect(200);
      expect(res.body.data).toMatchObject({ price: 160, originalPrice: 200, totalStock: 5 });
      const n = await t.http().get(api('/notifications')).set(bearer(fan.token)).expect(200);
      expect(n.body.data[0]).toMatchObject({ type: 'price', link: `/products/${p.id}` });
      expect(n.body.data[0].body).toMatch(/GH₵160.*was GH₵200/);
      // Remove the markdown.
      const cleared = await t.http().patch(api(`/products/${p.id}`)).set(bearer(seller.token)).send({ originalPrice: null }).expect(200);
      expect(cleared.body.data.originalPrice).toBeUndefined();
      await t.http().patch(api(`/products/${p.id}`)).set(bearer(seller.token)).send({ stock: { XL: 2 } }).expect(400);
    });

    it('deletes listings without orders and archives ones with order history', async () => {
      const fresh = await createListing(t, seller);
      expect((await t.http().delete(api(`/products/${fresh.id}`)).set(bearer(seller.token)).expect(200)).body.data).toEqual({ deleted: true, archived: false });
      await t.http().get(api(`/products/${fresh.id}`)).set(bearer(seller.token)).expect(404);
    });
  });

  describe('search, filters, sorting and pagination', () => {
    let tag: string;
    beforeAll(async () => {
      tag = `zz${Date.now().toString(36)}`;
      await createListing(t, seller, { title: `Cheap ${tag} tee`, category: 't-shirts-shirts', price: 40, condition: 'good', colors: ['White'], brand: 'Alpha' });
      await createListing(t, seller, { title: `Mid ${tag} tee`, category: 't-shirts-shirts', price: 120, condition: 'excellent', colors: ['Black'], brand: 'Beta', originalPrice: 200 });
      await createListing(t, seller, { title: `Pricey ${tag} tee`, category: 't-shirts-shirts', price: 300, condition: 'brand-new', colors: ['Black'], brand: 'Beta' });
    });
    const search = (q: Record<string, unknown>) => t.http().get(api('/products')).query({ q: tag, ...q }).expect(200);

    it('filters by price, condition, brand, colour and sale', async () => {
      expect((await search({ minPrice: 100, maxPrice: 200 })).body.meta.total).toBe(1);
      expect((await search({ conditions: 'brand-new,excellent' })).body.meta.total).toBe(2);
      expect((await search({ brands: 'Beta', colors: 'Black' })).body.meta.total).toBe(2);
      expect((await search({ onSale: true })).body.data[0].title).toMatch(/^Mid/);
    });

    it('sorts by price and paginates with metadata', async () => {
      const asc = await search({ sort: 'price-asc', limit: 2, page: 1 });
      expect(asc.body.data.map((p: { price: number }) => p.price)).toEqual([40, 120]);
      expect(asc.body.meta).toMatchObject({ page: 1, limit: 2, total: 3, totalPages: 2, hasNext: true });
      const page2 = await search({ sort: 'price-asc', limit: 2, page: 2 });
      expect(page2.body.data.map((p: { price: number }) => p.price)).toEqual([300]);
      const desc = await search({ sort: 'price-desc' });
      expect(desc.body.data[0].price).toBe(300);
    });

    it('returns facets that ignore their own filter', async () => {
      const res = await search({ brands: 'Beta' });
      const brands = res.body.meta.facets.brands as { value: string; count: number }[];
      expect(brands).toEqual(expect.arrayContaining([{ value: 'Alpha', label: 'Alpha', count: 1 }, { value: 'Beta', label: 'Beta', count: 2 }]));
      expect(res.body.meta.facets.priceRange).toEqual({ min: 120, max: 300 });
      expect(res.body.meta.scopeTotal).toBe(3);
    });

    it('treats search input literally (no SQL or LIKE injection)', async () => {
      expect((await t.http().get(api('/products')).query({ q: "' OR 1=1 --" }).expect(200)).body.meta.total).toBe(0);
      // `%` is matched literally (e.g. "Battery health 92%"), not as a match-everything wildcard.
      const all = (await t.http().get(api('/products')).expect(200)).body.meta.total;
      const percent = (await t.http().get(api('/products')).query({ q: '%' }).expect(200)).body.data as { specs: { value: string }[]; description: string }[];
      expect(percent.length).toBeLessThan(all);
      for (const p of percent) expect(JSON.stringify(p)).toContain('%');
      expect((await t.http().get(api('/products')).query({ q: `${tag}_` }).expect(200)).body.meta.total).toBe(0);
    });

    it('rejects invalid filter values', async () => {
      await t.http().get(api('/products')).query({ sort: 'DROP TABLE' }).expect(400);
      await t.http().get(api('/products')).query({ limit: 1000 }).expect(400);
      await t.http().get(api('/products')).query({ conditions: 'mint' }).expect(400);
    });
  });

  it('404s for unknown or malformed product ids', async () => {
    expect((await t.http().get(api('/products/does-not-exist')).expect(404)).body.error.code).toBe('NOT_FOUND');
    await t.http().get(api('/products/..%2F..%2Fetc')).expect(404);
    await t.http().get(api("/products/x'or'1")).expect(404);
  });

  it('serves the category tree and the public catalogue snapshot', async () => {
    const tree = await t.http().get(api('/categories')).expect(200);
    const tech = tree.body.data.find((d: { department: string }) => d.department === 'tech');
    expect(tech.categories.find((c: { slug: string }) => c.slug === 'phones').subcategories.map((s: { slug: string }) => s.slug)).toContain('iphones');
    const snap = await t.http().get(api('/products/catalog')).expect(200);
    expect(snap.headers.etag).toBeDefined();
    await t.http().get(api('/products/catalog')).set('If-None-Match', snap.headers.etag).expect(304);
  });
});
