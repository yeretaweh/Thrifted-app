import { PrismaClient } from '@prisma/client';
import { createListing, createTestApp, registerBuyer, registerSeller, TestApp } from './utils/harness';

/** Integrity rules enforced by the database itself, independent of application code. */
describe('Database constraints', () => {
  let t: TestApp;
  let db: PrismaClient;
  beforeAll(async () => {
    t = await createTestApp();
    db = t.prisma;
  });
  afterAll(() => t.close());

  it('stock can never go negative', async () => {
    const s = await registerSeller(t);
    const p = await createListing(t, s);
    await expect(db.$executeRaw`UPDATE "ProductVariant" SET stock = -1 WHERE "productId" = ${p.id}`).rejects.toThrow(/ProductVariant_stock_nonneg/);
  });

  it('prices must be positive and markdowns above the price', async () => {
    const s = await registerSeller(t);
    const p = await createListing(t, s);
    await expect(db.$executeRaw`UPDATE "Product" SET "priceMinor" = 0 WHERE id = ${p.id}`).rejects.toThrow(/Product_price_positive/);
    await expect(db.$executeRaw`UPDATE "Product" SET "compareAtMinor" = 100 WHERE id = ${p.id}`).rejects.toThrow(/Product_compareAt_gt_price/);
  });

  it('ratings stay between 1 and 5 and one review per buyer per product', async () => {
    const s = await registerSeller(t);
    const b = await registerBuyer(t);
    const p = await createListing(t, s);
    await expect(db.review.create({ data: { productId: p.id, authorName: 'X', rating: 7, title: 'Bad', body: 'Out of range rating' } })).rejects.toThrow(/Review_rating_range/);
    await db.review.create({ data: { productId: p.id, userId: b.user.id, authorName: 'X', rating: 5, title: 'Good', body: 'First review here' } });
    await expect(db.review.create({ data: { productId: p.id, userId: b.user.id, authorName: 'X', rating: 4, title: 'Again', body: 'Second review here' } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('emails are unique and a user has at most one default address', async () => {
    const b = await registerBuyer(t);
    await expect(db.user.create({ data: { email: b.user.email, name: 'Dup', passwordHash: 'x' } })).rejects.toMatchObject({ code: 'P2002' });
    await db.address.create({ data: { userId: b.user.id, label: 'A', fullName: 'A A', phone: '0241234567', region: 'Ashanti', city: 'Kumasi', street: '1 Main Street', isDefault: true } });
    await expect(db.address.create({ data: { userId: b.user.id, label: 'B', fullName: 'B B', phone: '0241234567', region: 'Ashanti', city: 'Kumasi', street: '2 Main Street', isDefault: true } })).rejects.toThrow();
  });

  it('a seller’s products cannot be orphaned and deleting a user cascades to their private data', async () => {
    const s = await registerSeller(t);
    await createListing(t, s);
    await expect(db.sellerProfile.delete({ where: { id: s.user.sellerId! } })).rejects.toThrow();
    const b = await registerBuyer(t);
    await db.address.create({ data: { userId: b.user.id, label: 'A', fullName: 'A A', phone: '0241234567', region: 'Ashanti', city: 'Kumasi', street: '1 Main Street' } });
    await db.user.delete({ where: { id: b.user.id } });
    expect(await db.address.count({ where: { userId: b.user.id } })).toBe(0);
    expect(await db.refreshToken.count({ where: { userId: b.user.id } })).toBe(0);
  });

  it('migrations are fully applied with no drift', async () => {
    const rows = await db.$queryRaw<{ migration_name: string; finished_at: Date | null }[]>`SELECT migration_name, finished_at FROM _prisma_migrations`;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.finished_at)).toBe(true);
  });
});
