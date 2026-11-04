/**
 * Seeds reference data (categories, delivery options, promo codes, an admin)
 * and — outside production — the demo marketplace: 12 shops, 252 listings,
 * imported reviews and a demo buyer. Safe to run repeatedly: existing rows are
 * updated or left alone, never duplicated.
 *
 *   npm run db:seed
 *
 * Environment: DATABASE_URL, SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD,
 * SEED_DEMO_DATA (default true unless NODE_ENV=production).
 */
import { Condition, Department, PrismaClient, SizeSystem } from '@prisma/client';
import argon2 from 'argon2';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { searchDocument } from '../src/modules/catalog/product.mapper';
import { colorHex, specKey } from '../src/modules/catalog/taxonomy';

if (existsSync(join(__dirname, '..', '.env')) && process.env.NODE_ENV !== 'production') process.loadEnvFile(join(__dirname, '..', '.env'));

interface SeedData {
  departments: { slug: Department; categories: { slug: string; name: string; subcategories: { slug: string; name: string }[] }[] }[];
  extraCategories: { department: Department; slug: string; name: string }[];
  sellers: { id: string; name: string; owner: string; avatar: string; banner: string; location: string; bio: string; specialty: string; sales: number; joined: number; responseTime: string; verified: boolean; focus?: 'fashion' | 'tech' }[];
  products: {
    id: string; title: string; brand: string; department: Department; category: string; type: string; description: string; price: number; originalPrice: number | null;
    condition: string; conditionNote: string; sizeSystem: string; sizes: { label: string; stock: number }[]; colors: string[];
    images: { url: string; card: string; thumb: string; alt: string }[]; sellerId: string; material: string; era: string | null; tags: string[];
    subcategories: string[]; specs: { label: string; value: string }[]; warranty: string | null; optionLabel: string; listedDaysAgo: number; popularity: number; flashDeal: boolean;
  }[];
  reviews: { productId: string; author: string; rating: number; title: string; body: string; size: string | null; verified: boolean; daysAgo: number }[];
}

const prisma = new PrismaClient();
const production = process.env.NODE_ENV === 'production';
const demo = (process.env.SEED_DEMO_DATA ?? (production ? 'false' : 'true')) === 'true';
const DAY = 86_400_000;
const hash = (p: string) => argon2.hash(p, { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 });
const kebabToDb = <T>(v: string) => v.replace(/-/g, '_') as T;

async function categories(data: SeedData) {
  let order = 0;
  for (const d of data.departments) {
    for (const c of d.categories) {
      const parent = await prisma.category.upsert({
        where: { department_slug: { department: d.slug, slug: c.slug } },
        create: { department: d.slug, slug: c.slug, name: c.name, sortOrder: order++ },
        update: { name: c.name },
      });
      for (const s of c.subcategories) {
        await prisma.category.upsert({
          where: { department_slug: { department: d.slug, slug: s.slug } },
          create: { department: d.slug, slug: s.slug, name: s.name, parentId: parent.id, sortOrder: order++ },
          update: { name: s.name, parentId: parent.id },
        });
      }
    }
  }
  for (const c of data.extraCategories) {
    await prisma.category.upsert({
      where: { department_slug: { department: c.department, slug: c.slug } },
      create: { department: c.department, slug: c.slug, name: c.name, sortOrder: order++ },
      update: {},
    });
  }
}

async function reference() {
  const shipping = [
    { code: 'standard', label: 'Standard delivery', detail: 'Nationwide via courier', priceMinor: 3500, minDays: 2, maxDays: 4, freeOverMinor: 50_000, regions: [], sortOrder: 0 },
    { code: 'express', label: 'Express delivery', detail: 'Greater Accra & Kumasi only', priceMinor: 6000, minDays: 1, maxDays: 1, freeOverMinor: null, regions: ['Greater Accra', 'Ashanti'], sortOrder: 1 },
    { code: 'pickup', label: 'Collect from seller hub', detail: 'Free · Accra, Kumasi or Takoradi', priceMinor: 0, minDays: 1, maxDays: 2, freeOverMinor: null, regions: [], sortOrder: 2 },
  ];
  for (const m of shipping) await prisma.shippingMethod.upsert({ where: { code: m.code }, create: m, update: m });

  const promos = [
    { code: 'THRIFT10', description: '10% off your order', type: 'percent' as const, value: 10, minSubtotalMinor: null },
    { code: 'WELCOME15', description: '15% off orders over GH₵400', type: 'percent' as const, value: 15, minSubtotalMinor: 40_000 },
    { code: 'SNEAKERS20', description: '20% off orders over GH₵1,000', type: 'percent' as const, value: 20, minSubtotalMinor: 100_000 },
  ];
  for (const p of promos) await prisma.promotion.upsert({ where: { code: p.code }, create: p, update: {} });

  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? (production ? '' : 'admin@example.com')).toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? (production ? '' : 'AdminPassword123');
  if (!adminEmail || !adminPassword) {
    console.log('Skipping admin account: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD.');
    return;
  }
  if (production && adminPassword.length < 12) throw new Error('SEED_ADMIN_PASSWORD must be at least 12 characters in production.');
  const exists = await prisma.user.findUnique({ where: { email: adminEmail } });
  if (!exists) {
    await prisma.user.create({ data: { email: adminEmail, name: 'Taweh Admin', role: 'admin', passwordHash: await hash(adminPassword), emailVerifiedAt: new Date() } });
    console.log(`Admin account created: ${adminEmail}`);
  }
}

async function demoMarketplace(data: SeedData) {
  const sellerHash = await hash('DemoPassword123');
  for (const s of data.sellers) {
    const email = `${s.id}@example.com`;
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, name: s.owner, role: 'seller', passwordHash: sellerHash, avatarUrl: s.avatar, emailVerifiedAt: new Date() },
      update: {},
    });
    await prisma.sellerProfile.upsert({
      where: { id: s.id },
      create: {
        id: s.id, userId: user.id, name: s.name, bio: s.bio, location: s.location, specialty: s.specialty, focus: s.focus ?? 'fashion',
        avatarUrl: s.avatar, bannerUrl: s.banner, responseTime: s.responseTime, verified: s.verified, verifiedAt: s.verified ? new Date() : null,
        salesCount: s.sales, joinedAt: new Date(s.joined, 0, 15),
      },
      update: {},
    });
  }

  const buyer = await prisma.user.upsert({
    where: { email: 'ama@example.com' },
    create: {
      email: 'ama@example.com', name: 'Demo Buyer', phone: '', role: 'buyer', passwordHash: await hash('DemoPassword123'), emailVerifiedAt: new Date(),
      buyerProfile: { create: {} },
      addresses: { create: { label: 'Home', fullName: 'Demo Buyer', phone: '', region: 'Greater Accra', city: 'East Legon', street: '1 Demo Street', gps: 'GA-000-0000', isDefault: true } },
    },
    update: {},
  });

  const cats = await prisma.category.findMany();
  const cat = (dept: Department, slug: string) => cats.find((c) => c.department === dept && c.slug === slug);
  const now = Date.now();
  let created = 0;
  for (const p of data.products) {
    if (await prisma.product.findUnique({ where: { id: p.id }, select: { id: true } })) continue;
    const category = cat(p.department, p.category);
    if (!category) throw new Error(`Missing category ${p.department}/${p.category} for ${p.id}`);
    const subs = p.subcategories.map((s) => cat(p.department, s)!);
    await prisma.product.create({
      data: {
        id: p.id, sellerId: p.sellerId, categoryId: category.id, department: p.department, title: p.title, brand: p.brand, type: p.type,
        description: p.description, material: p.material, era: p.era, condition: kebabToDb<Condition>(p.condition), conditionNote: p.conditionNote,
        priceMinor: Math.round(p.price * 100), compareAtMinor: p.originalPrice ? Math.round(p.originalPrice * 100) : null,
        sizeSystem: kebabToDb<SizeSystem>(p.sizeSystem), optionLabel: p.optionLabel, warranty: p.warranty, tags: p.tags, flashDeal: p.flashDeal,
        popularity: p.popularity, totalStock: p.sizes.reduce((s, x) => s + x.stock, 0), listedAt: new Date(now - p.listedDaysAgo * DAY),
        searchText: searchDocument({
          title: p.title, brand: p.brand, type: p.type, categoryName: category.name, subcategoryNames: subs.map((s) => s.name), tags: p.tags,
          colors: p.colors, era: p.era, material: p.material, specs: p.specs, description: p.description,
        }),
        variants: { create: p.sizes.map((s, i) => ({ label: s.label, stock: s.stock, position: i })) },
        colors: { create: p.colors.map((name, i) => ({ name, hex: colorHex(name), position: i })) },
        specs: { create: p.specs.map((s, i) => ({ label: s.label, value: s.value, key: specKey(s.label), position: i })) },
        subcategories: { create: subs.map((s) => ({ categoryId: s.id })) },
        images: { create: p.images.map((img, i) => ({ url: img.url, cardUrl: img.card, thumbUrl: img.thumb, alt: img.alt, position: i })) },
      },
    });
    const reviews = data.reviews.filter((r) => r.productId === p.id);
    if (reviews.length) {
      await prisma.review.createMany({
        data: reviews.map((r) => ({ productId: p.id, authorName: r.author, rating: r.rating, title: r.title, body: r.body, size: r.size, verified: r.verified, createdAt: new Date(now - r.daysAgo * DAY) })),
      });
    }
    created++;
  }

  // Denormalised ratings, from the imported reviews.
  await prisma.$executeRaw`
    UPDATE "Product" p SET "ratingAvg" = COALESCE(r.avg, 0), "ratingCount" = COALESCE(r.n, 0)
    FROM (SELECT p2.id, AVG(rv.rating)::float AS avg, COUNT(rv.id)::int AS n FROM "Product" p2 LEFT JOIN "Review" rv ON rv."productId" = p2.id AND rv.status = 'published' GROUP BY p2.id) r
    WHERE r.id = p.id`;
  await prisma.$executeRaw`
    UPDATE "SellerProfile" s SET "ratingAvg" = COALESCE(r.avg, 0), "ratingCount" = COALESCE(r.n, 0)
    FROM (SELECT p."sellerId" AS id, AVG(rv.rating)::float AS avg, COUNT(rv.id)::int AS n FROM "Product" p JOIN "Review" rv ON rv."productId" = p.id AND rv.status = 'published' GROUP BY p."sellerId") r
    WHERE r.id = s.id`;
  console.log(`Demo marketplace: ${data.sellers.length} shops, ${created} new listings, buyer ${buyer.email}`);
}

async function main() {
  // Works from source (ts-node) and from the compiled copy in dist-seed/ inside the Docker image.
  const file = [join(__dirname, 'seed-data', 'catalog.json'), join(process.cwd(), 'prisma', 'seed-data', 'catalog.json')].find(existsSync);
  if (!file) throw new Error('prisma/seed-data/catalog.json not found');
  const data: SeedData = JSON.parse(readFileSync(file, 'utf8'));
  await categories(data);
  await reference();
  if (demo) await demoMarketplace(data);
  else console.log('Demo data skipped (SEED_DEMO_DATA=false).');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
