import {
  BusinessDomainKey,
  Motif,
  OrderView,
  ProductLook,
  ProductView,
  SellerDomainView,
  StoreView,
} from './models';

export interface StorePersona {
  tagline: string;
  story: string;
  city: string;
  since: string;
  accent: string;
  accentSoft: string;
  ink: string;
}

const T0 = '2026-11-02T09:00:00.000Z';

function domains(
  spec: Partial<Record<BusinessDomainKey, Partial<SellerDomainView>>>,
): SellerDomainView[] {
  return (['catalog', 'orders', 'payments'] as BusinessDomainKey[]).map((domain) => ({
    domain,
    enabled: true,
    deployed: false,
    endpoint: null,
    version: null,
    metadata: {},
    updatedAt: T0,
    ...(spec[domain] ?? {}),
  }));
}

export const SEED_STORES: StoreView[] = [
  {
    id: 'a1c4e2f0-7b3d-4c8e-9f21-5d6a7b8c9e01',
    name: 'Mara & Thread',
    slug: 'mara-thread',
    customDomain: 'shop.maraandthread.com',
    createdAt: T0,
    updatedAt: T0,
    domains: domains({
      catalog: { deployed: true, endpoint: 'https://catalog.maraandthread.com', version: '2.4.1' },
      orders: { deployed: true, endpoint: 'https://orders.maraandthread.com', version: '1.9.0' },
      payments: { deployed: false, endpoint: null, version: '0.8.2' },
    }),
  },
  {
    id: 'b2d5f3a1-8c4e-4d9f-a032-6e7b8c9d0f12',
    name: 'Archive 09',
    slug: 'archive-09',
    customDomain: null,
    createdAt: '2026-11-14T12:30:00.000Z',
    updatedAt: '2026-12-01T08:10:00.000Z',
    domains: domains({
      catalog: { deployed: true, endpoint: 'https://catalog.archive09.studio', version: '3.1.0' },
      orders: { deployed: true, endpoint: 'https://orders.archive09.studio', version: '3.1.0' },
      payments: { deployed: true, endpoint: 'https://pay.archive09.studio', version: '1.4.3' },
    }),
  },
  {
    id: 'c3e6a4b2-9d5f-4eaf-b143-7f8c9d0e1a23',
    name: 'Sunday Market Club',
    slug: 'sunday-market',
    customDomain: 'sundaymarketclub.co',
    createdAt: '2026-12-03T16:45:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    domains: domains({
      catalog: { deployed: true, endpoint: 'https://catalog.sundaymarketclub.co', version: '1.2.0' },
      orders: { deployed: false },
      payments: { enabled: false },
    }),
  },
  {
    id: 'd4f7b5c3-0e6a-4fb0-8254-8a9d0e1f2b34',
    name: 'North Loop Vintage',
    slug: 'north-loop',
    customDomain: null,
    createdAt: '2026-12-10T11:15:00.000Z',
    updatedAt: '2026-12-20T19:22:00.000Z',
    domains: domains({
      catalog: { deployed: true, endpoint: 'https://catalog.northloopvintage.com', version: '1.0.4' },
      orders: { deployed: true, endpoint: 'https://orders.northloopvintage.com', version: '1.0.4' },
      payments: { deployed: true, endpoint: 'https://pay.northloopvintage.com', version: '2.0.0' },
    }),
  },
];

export const PERSONAS: Record<string, StorePersona> = {
  'mara-thread': {
    tagline: 'Soft tailoring, found and mended by hand.',
    story:
      'Mara started with one rail of wool coats from her grandmother\'s attic in Lisbon. Every piece is steamed, repaired and photographed in daylight before it goes up.',
    city: 'Lisbon',
    since: '2019',
    accent: '#b4552d',
    accentSoft: '#f3dfd2',
    ink: '#2a1d16',
  },
  'archive-09': {
    tagline: 'Deadstock sportswear and quiet 90s tailoring.',
    story:
      'A two-person archive in a converted print shop. They buy whole collections, catalogue every label, and release small drops on the first Friday of the month.',
    city: 'Berlin',
    since: '2021',
    accent: '#2f5d50',
    accentSoft: '#d9e6df',
    ink: '#14211d',
  },
  'sunday-market': {
    tagline: 'Weekend finds, priced like the market stall.',
    story:
      'Three friends who met at the Feira da Ladra. Expect linen, hand-thrown ceramics and the occasional perfect leather tote.',
    city: 'Porto',
    since: '2022',
    accent: '#c2410c',
    accentSoft: '#fbe3cf',
    ink: '#2b1a10',
  },
  'north-loop': {
    tagline: 'Workwear with a second life and a story.',
    story:
      'Run from a brick storefront on the North Loop. Chore coats, selvedge and boots that have already walked a few thousand miles.',
    city: 'Minneapolis',
    since: '2017',
    accent: '#8a5a2b',
    accentSoft: '#efe1cf',
    ink: '#241a12',
  },
};

export const DEFAULT_PERSONA: StorePersona = {
  tagline: 'An independent shop on Thrifted.',
  story: 'Curated second-hand pieces, sold directly by the people who found them.',
  city: 'Independent',
  since: '2026',
  accent: '#b4552d',
  accentSoft: '#f3dfd2',
  ink: '#2a1d16',
};

interface Seed {
  id: string;
  seller: number;
  name: string;
  sku: string;
  description: string;
  priceCents: number;
  stock: number;
  look: ProductLook;
}

const look = (
  category: string,
  condition: string,
  motif: Motif,
  palette: [string, string, string],
  image: string | null = null,
): ProductLook => ({ category, condition, motif, palette, image });

const SEEDS: Seed[] = [
  { id: '10000000-0000-4000-8000-000000000001', seller: 0, name: 'Camel wool overcoat', sku: 'MT-COAT-01', description: 'Heavy camel wool, horn buttons, hand-relined in cupro. Excellent condition with a faint trace of cedar.', priceCents: 14800, stock: 1, look: look('Outerwear', 'Excellent', 'jacket', ['#c8a27a', '#8c6239', '#f6efe6']) },
  { id: '10000000-0000-4000-8000-000000000002', seller: 0, name: 'Slate slip dress', sku: 'MT-DRS-04', description: 'Bias-cut viscose slip in dusty slate blue. Adjustable straps, no marks.', priceCents: 6200, stock: 2, look: look('Dresses', 'Excellent', 'dress', ['#6f8a9c', '#3d5566', '#eef2f4'], 'images/dress.jpeg') },
  { id: '10000000-0000-4000-8000-000000000003', seller: 0, name: 'Hand-knit mohair cardigan', sku: 'MT-KNT-02', description: 'Oversized mohair blend in oatmeal, wooden buttons. Gently loved, beautifully soft.', priceCents: 7400, stock: 3, look: look('Knitwear', 'Good', 'knit', ['#d9c7a8', '#a48d68', '#faf6ee']) },
  { id: '10000000-0000-4000-8000-000000000004', seller: 0, name: 'Silk scarf, botanical print', sku: 'MT-SCF-07', description: 'Square silk twill with hand-rolled edges. Deadstock, still with the tissue.', priceCents: 3800, stock: 4, look: look('Accessories', 'Deadstock', 'scarf', ['#c46a4a', '#7d3b2a', '#f8ebe3']) },
  { id: '10000000-0000-4000-8000-000000000005', seller: 0, name: 'Leather tote, black saffiano', sku: 'MT-BAG-03', description: 'Structured saffiano leather tote with brushed gold hardware. Light wear on the base corners.', priceCents: 9600, stock: 1, look: look('Bags', 'Good', 'bag', ['#2b2b2b', '#111111', '#f1efec'], 'images/bag.jpeg') },
  { id: '10000000-0000-4000-8000-000000000006', seller: 0, name: 'Linen shirt dress, ivory', sku: 'MT-DRS-09', description: 'Washed ivory linen with mother-of-pearl buttons and a self belt.', priceCents: 5800, stock: 0, look: look('Dresses', 'Excellent', 'dress', ['#e8dfcf', '#b9ab92', '#fbf8f2']) },

  { id: '20000000-0000-4000-8000-000000000001', seller: 1, name: 'Adidas Gazelle platform, cream', sku: 'A09-SNK-11', description: 'Cream suede Gazelle Bold with collegiate navy stripes. Worn twice, original box.', priceCents: 8900, stock: 1, look: look('Footwear', 'Excellent', 'sneaker', ['#e9dcc3', '#2c3e66', '#f7f1e6'], 'images/sneaker.jpeg') },
  { id: '20000000-0000-4000-8000-000000000002', seller: 1, name: 'Minimal steel watch', sku: 'A09-WTC-02', description: 'Brushed steel case, white dial, tan leather strap. Serviced in October.', priceCents: 12500, stock: 1, look: look('Accessories', 'Excellent', 'watch', ['#d8d4cc', '#8a5a36', '#f4f2ee'], 'images/watch.jpeg') },
  { id: '20000000-0000-4000-8000-000000000003', seller: 1, name: 'Selvedge denim jacket', sku: 'A09-DNM-05', description: 'Rigid 14oz selvedge trucker, indigo still deep. Deadstock from a closed Osaka shop.', priceCents: 11200, stock: 2, look: look('Denim', 'Deadstock', 'denim', ['#2f4468', '#1b2940', '#e9edf3']) },
  { id: '20000000-0000-4000-8000-000000000004', seller: 1, name: 'Nylon track jacket, forest', sku: 'A09-OUT-08', description: 'Late 90s nylon shell in forest green with contrast piping. Crisp, no fading.', priceCents: 6700, stock: 3, look: look('Outerwear', 'Excellent', 'jacket', ['#2f5d50', '#1d3a32', '#e6efe9']) },
  { id: '20000000-0000-4000-8000-000000000005', seller: 1, name: 'Pleated wool trousers', sku: 'A09-TRS-03', description: 'Charcoal wool with double pleats and a long break. Tailored waist, 32.', priceCents: 5400, stock: 2, look: look('Tailoring', 'Good', 'denim', ['#4a4a4f', '#2a2a2e', '#efeff1']) },
  { id: '20000000-0000-4000-8000-000000000006', seller: 1, name: 'Graphic tee, print shop edition', sku: 'A09-TEE-14', description: 'Screen-printed in house on heavyweight cotton. Loved, with a soft vintage wash.', priceCents: 2900, stock: 6, look: look('Tops', 'Loved', 'shirt', ['#d7d0c4', '#3a3632', '#f8f5f0']) },

  { id: '30000000-0000-4000-8000-000000000001', seller: 2, name: 'Terracotta table lamp', sku: 'SMC-HOM-01', description: 'Hand-thrown terracotta base with a linen shade. Rewired and tested.', priceCents: 8200, stock: 2, look: look('Home', 'Good', 'lamp', ['#c4622d', '#7a3a1c', '#f9ece2']) },
  { id: '30000000-0000-4000-8000-000000000002', seller: 2, name: 'Market tote, waxed canvas', sku: 'SMC-BAG-02', description: 'Waxed canvas market tote with leather handles. Develops a beautiful patina.', priceCents: 4600, stock: 5, look: look('Bags', 'Excellent', 'bag', ['#b08968', '#6e4f33', '#f6efe6']) },
  { id: '30000000-0000-4000-8000-000000000003', seller: 2, name: 'Striped cotton shirt', sku: 'SMC-TOP-06', description: 'Breton stripe in washed navy, boxy fit. Soft from years of Sundays.', priceCents: 3400, stock: 3, look: look('Tops', 'Loved', 'shirt', ['#f1ece2', '#2b3d5c', '#faf8f4']) },
  { id: '30000000-0000-4000-8000-000000000004', seller: 2, name: 'Linen apron dress, rust', sku: 'SMC-DRS-03', description: 'Cross-back linen apron dress in rust. Deep pockets, made to be lived in.', priceCents: 5100, stock: 2, look: look('Dresses', 'Excellent', 'dress', ['#b4552d', '#74341b', '#f8e9df']) },
  { id: '30000000-0000-4000-8000-000000000005', seller: 2, name: 'Stoneware mug pair', sku: 'SMC-HOM-09', description: 'Two speckled stoneware mugs, glazed by hand. No chips.', priceCents: 2800, stock: 0, look: look('Home', 'Good', 'lamp', ['#cfc6b8', '#7d7468', '#f7f4ef']) },

  { id: '40000000-0000-4000-8000-000000000001', seller: 3, name: 'Canvas chore coat', sku: 'NL-OUT-01', description: 'Blanket-lined canvas chore coat, faded to a warm khaki. Honest wear at the cuffs.', priceCents: 9800, stock: 1, look: look('Outerwear', 'Loved', 'jacket', ['#b59a6d', '#6f5a38', '#f6f0e4']) },
  { id: '40000000-0000-4000-8000-000000000002', seller: 3, name: '501 jeans, 1994', sku: 'NL-DNM-94', description: 'Made in USA 501s with a natural fade and honeycombs. Waist 31, inseam 32.', priceCents: 7600, stock: 2, look: look('Denim', 'Good', 'denim', ['#4d6a8f', '#2c4260', '#edf1f6']) },
  { id: '40000000-0000-4000-8000-000000000003', seller: 3, name: 'Shearling collar jacket', sku: 'NL-OUT-04', description: 'Corduroy jacket with a shearling collar. Warm, heavy, and ready for January.', priceCents: 13400, stock: 1, look: look('Outerwear', 'Excellent', 'jacket', ['#7a5a3a', '#e6d8c3', '#f8f3ea']) },
  { id: '40000000-0000-4000-8000-000000000004', seller: 3, name: 'Wool watch cap', sku: 'NL-ACC-02', description: 'Ribbed wool watch cap in charcoal. Deadstock military surplus.', priceCents: 2200, stock: 8, look: look('Accessories', 'Deadstock', 'knit', ['#3b3b3f', '#1f1f22', '#eeeeef']) },
  { id: '40000000-0000-4000-8000-000000000005', seller: 3, name: 'Leather work boots', sku: 'NL-FTW-06', description: 'Resoled leather work boots, size 9. New soles, original uppers.', priceCents: 11900, stock: 1, look: look('Footwear', 'Good', 'sneaker', ['#6b4428', '#3a2415', '#f3ebe2']) },
];

export const SEED_LOOKS: Record<string, ProductLook> = Object.fromEntries(SEEDS.map((s) => [s.id, s.look]));

export function seedProducts(): ProductView[] {
  return SEEDS.map((s, i) => ({
    id: s.id,
    sellerId: SEED_STORES[s.seller].id,
    sku: s.sku,
    name: s.name,
    description: s.description,
    priceCents: s.priceCents,
    currency: 'USD',
    stock: s.stock,
    createdAt: new Date(Date.parse(T0) + i * 36e5).toISOString(),
    updatedAt: new Date(Date.parse(T0) + i * 36e5).toISOString(),
  }));
}

export function seedOrders(): OrderView[] {
  const p = seedProducts();
  const mara = SEED_STORES[0].id;
  const archive = SEED_STORES[1].id;
  return [
    {
      id: '90000000-0000-4000-8000-000000000001',
      sellerId: mara,
      status: 'placed',
      customerEmail: 'ines.costa@example.com',
      totalCents: p[1].priceCents,
      currency: 'USD',
      createdAt: '2026-12-24T18:12:00.000Z',
      items: [{ productId: p[1].id, quantity: 1, unitPriceCents: p[1].priceCents }],
    },
    {
      id: '90000000-0000-4000-8000-000000000002',
      sellerId: mara,
      status: 'fulfilled',
      customerEmail: 'jonas.k@example.com',
      totalCents: p[3].priceCents * 2,
      currency: 'USD',
      createdAt: '2026-12-21T10:04:00.000Z',
      items: [{ productId: p[3].id, quantity: 2, unitPriceCents: p[3].priceCents }],
    },
    {
      id: '90000000-0000-4000-8000-000000000003',
      sellerId: archive,
      status: 'placed',
      customerEmail: 'lena.m@example.com',
      totalCents: p[6].priceCents + p[11].priceCents,
      currency: 'USD',
      createdAt: '2026-12-23T21:40:00.000Z',
      items: [
        { productId: p[6].id, quantity: 1, unitPriceCents: p[6].priceCents },
        { productId: p[11].id, quantity: 1, unitPriceCents: p[11].priceCents },
      ],
    },
  ];
}
