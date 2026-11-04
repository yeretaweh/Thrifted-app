import { Condition, Department, Product, ProductColor, SizeSystem } from '../models/product';
import { PhotoKey } from './images';

export interface SubcategoryDef {
  slug: string;
  label: string;
}

export interface CategoryDef {
  slug: string;
  label: string;
  photo: PhotoKey;
  /** Electronics groups are split into subcategories (Phones → iPhones, Tablets…). */
  subcategories?: SubcategoryDef[];
}

export interface DepartmentDef {
  slug: Department;
  label: string;
  tagline: string;
  hero: PhotoKey;
  categories: CategoryDef[];
}

export const DEPARTMENTS: DepartmentDef[] = [
  {
    slug: 'women',
    label: 'Women',
    tagline: 'Dresses, denim, bags and statement pieces — every one hand-checked.',
    hero: 'womanSunnies',
    categories: [
      { slug: 'dresses', label: 'Dresses', photo: 'dressFloralWrap' },
      { slug: 'tops-blouses', label: 'Tops & Blouses', photo: 'blouseEmbroidered' },
      { slug: 't-shirts-shirts', label: 'T-Shirts & Shirts', photo: 'teeGraphicW' },
      { slug: 'jeans-trousers', label: 'Jeans & Trousers', photo: 'momJeans' },
      { slug: 'skirts', label: 'Skirts', photo: 'skirtPleatWhite' },
      { slug: 'shorts', label: 'Shorts', photo: 'shortsDenimW' },
      { slug: 'hoodies-sweatshirts', label: 'Hoodies & Sweatshirts', photo: 'sweatOrangeW' },
      { slug: 'jackets-coats', label: 'Jackets & Coats', photo: 'trenchCamelW' },
      { slug: 'sweaters', label: 'Knitwear', photo: 'sweaterCream' },
      { slug: 'jumpsuits', label: 'Jumpsuits & Playsuits', photo: 'playsuitOlive' },
      { slug: 'sportswear', label: 'Activewear', photo: 'leggingsTeal' },
      { slug: 'shoes', label: 'Shoes, Heels & Sneakers', photo: 'heelsFloral' },
      { slug: 'handbags', label: 'Handbags & Purses', photo: 'bagRedTop' },
      { slug: 'accessories', label: 'Accessories', photo: 'necklacesLayered' },
    ],
  },
  {
    slug: 'men',
    label: 'Men',
    tagline: 'Workwear, tailoring, sneakers and vintage outerwear with real character.',
    hero: 'streetMan',
    categories: [
      { slug: 'hoodies-sweatshirts', label: 'Hoodies & Sweatshirts', photo: 'hoodieGrey' },
      { slug: 't-shirts-shirts', label: 'T-Shirts & Shirts', photo: 'teeWhiteMan' },
      { slug: 'trousers-jeans', label: 'Trousers & Jeans', photo: 'chinosKhaki' },
      { slug: 'shorts', label: 'Shorts', photo: 'shortsRedMan' },
      { slug: 'jackets-coats', label: 'Jackets & Coats', photo: 'leatherJacketMan' },
      { slug: 'sweaters', label: 'Sweaters & Knitwear', photo: 'knitFlatlay' },
      { slug: 'suits-formal', label: 'Suits & Formal Wear', photo: 'suitNavy' },
      { slug: 'sportswear', label: 'Sportswear', photo: 'runnerMan' },
      { slug: 'shoes', label: 'Shoes & Sneakers', photo: 'af1Wheat' },
      { slug: 'accessories', label: 'Accessories', photo: 'flatlayMenAcc' },
    ],
  },
  {
    slug: 'tech',
    label: 'Tech & Electronics',
    tagline: 'Phones, laptops, TVs, gaming and home appliances — tested, graded and backed by seller warranty.',
    hero: 'gadgetsFlatlay',
    categories: [
      {
        slug: 'phones',
        label: 'Phones & Mobile Devices',
        photo: 'iphone13Pro',
        subcategories: [
          { slug: 'smartphones', label: 'Smartphones' },
          { slug: 'iphones', label: 'iPhones' },
          { slug: 'android-phones', label: 'Android Phones' },
          { slug: 'tablets', label: 'Tablets' },
          { slug: 'feature-phones', label: 'Feature Phones' },
          { slug: 'phone-accessories', label: 'Phone Accessories' },
          { slug: 'chargers-power-banks', label: 'Chargers & Power Banks' },
          { slug: 'earphones-headphones', label: 'Earphones & Headphones' },
        ],
      },
      {
        slug: 'computers',
        label: 'Computers & Accessories',
        photo: 'macbookAir',
        subcategories: [
          { slug: 'laptops', label: 'Laptops' },
          { slug: 'desktops', label: 'Desktop Computers' },
          { slug: 'monitors', label: 'Monitors' },
          { slug: 'keyboards-mice', label: 'Keyboards & Mice' },
          { slug: 'computer-accessories', label: 'Computer Accessories' },
          { slug: 'storage', label: 'Storage Devices' },
          { slug: 'printers', label: 'Printers' },
        ],
      },
      {
        slug: 'tv-entertainment',
        label: 'TV & Entertainment',
        photo: 'tvNetflix',
        subcategories: [
          { slug: 'smart-tvs', label: 'Smart TVs' },
          { slug: 'led-tvs', label: 'LED TVs' },
          { slug: 'oled-tvs', label: 'OLED TVs' },
          { slug: 'soundbars', label: 'Soundbars' },
          { slug: 'speakers', label: 'Speakers' },
          { slug: 'home-theatre', label: 'Home Theatre' },
          { slug: 'gaming-consoles', label: 'Gaming Consoles' },
          { slug: 'gaming-accessories', label: 'Gaming Accessories' },
        ],
      },
      {
        slug: 'home-appliances',
        label: 'Home & Kitchen Appliances',
        photo: 'fridgeRetro',
        subcategories: [
          { slug: 'refrigerators', label: 'Refrigerators' },
          { slug: 'washing-machines', label: 'Washing Machines' },
          { slug: 'air-conditioners', label: 'Air Conditioners' },
          { slug: 'microwaves', label: 'Microwaves' },
          { slug: 'electric-kettles', label: 'Electric Kettles' },
          { slug: 'blenders', label: 'Blenders' },
          { slug: 'rice-cookers', label: 'Rice Cookers' },
          { slug: 'fans', label: 'Fans' },
        ],
      },
    ],
  },
  {
    slug: 'unisex',
    label: 'Unisex',
    tagline: 'Gender-free staples: oversized tees, sneakers, backpacks and more.',
    hero: 'colorTeesRack',
    categories: [
      { slug: 'hoodies-sweatshirts', label: 'Hoodies & Sweatshirts', photo: 'sweatWhite' },
      { slug: 't-shirts-shirts', label: 'T-Shirts', photo: 'teeGraphicBeige' },
      { slug: 'shoes', label: 'Sneakers', photo: 'converseBeige' },
      { slug: 'bags-backpacks', label: 'Bags & Backpacks', photo: 'backpackNavy' },
      { slug: 'accessories', label: 'Accessories', photo: 'rayban' },
    ],
  },
];

/** Women's sportswear, sweaters and unisex jackets aren't top-level nav items but still need labels. */
const EXTRA_CATEGORY_LABELS: Record<string, string> = {
  sportswear: 'Sportswear',
  sweaters: 'Sweaters & Knitwear',
  'jackets-coats': 'Jackets & Coats',
  'bags-backpacks': 'Bags & Backpacks',
};

export function departmentDef(slug: string | null | undefined): DepartmentDef | undefined {
  return DEPARTMENTS.find((d) => d.slug === slug);
}

/** Fashion departments shown with Men's/Women's mega menus. */
export const FASHION_DEPARTMENTS = DEPARTMENTS.filter((d) => d.slug === 'women' || d.slug === 'men');
export const TECH = DEPARTMENTS.find((d) => d.slug === 'tech')!;

export function subcategoryDef(slug: string | null | undefined): (SubcategoryDef & { category: string }) | undefined {
  for (const c of TECH.categories) {
    const sub = c.subcategories?.find((s) => s.slug === slug);
    if (sub) return { ...sub, category: c.slug };
  }
  return undefined;
}

/** "Men's Fashion", "Unisex Fashion", "Tech & Electronics". */
export function departmentTitle(d: DepartmentDef): string {
  return d.slug === 'tech' ? 'Technology & Electronics' : d.slug === 'unisex' ? 'Unisex Fashion' : `${d.label}'s Fashion`;
}

export function categoryLabel(slug: string, dept?: Department): string {
  const inDept = dept && departmentDef(dept)?.categories.find((c) => c.slug === slug);
  if (inDept) return inDept.label;
  for (const d of DEPARTMENTS) {
    const c = d.categories.find((c) => c.slug === slug);
    if (c) return c.label;
  }
  return EXTRA_CATEGORY_LABELS[slug] ?? slug;
}

export interface CollectionDef {
  slug: string;
  label: string;
  description: string;
  photo: PhotoKey;
  match: (p: Product, now: number) => boolean;
  /** Collections like New Arrivals read best in a particular order. */
  defaultSort?: SortKey;
}

const DAY = 86_400_000;
const BAG_TYPES = new Set(['backpack', 'handbag', 'tote', 'crossbody', 'shoulder-bag']);

export const COLLECTIONS: CollectionDef[] = [
  {
    slug: 'new-arrivals',
    label: 'New Arrivals',
    description: 'Fresh drops from our sellers, listed in the last two weeks.',
    photo: 'rackWhite',
    match: (p, now) => now - p.listedAt.getTime() <= 14 * DAY,
    defaultSort: 'newest',
  },
  {
    slug: 'trending',
    label: 'Trending Now',
    description: 'The pieces everyone is saving, viewing and buying this week.',
    photo: 'womanRedTee',
    match: (p) => p.popularity >= 80,
    defaultSort: 'popular',
  },
  {
    slug: 'deals',
    label: 'Deals & Markdowns',
    description: 'Reduced prices on quality-checked pre-loved fashion.',
    photo: 'shopperCoat',
    match: (p) => !!p.originalPrice,
    defaultSort: 'discount',
  },
  {
    slug: 'flash-deals',
    label: 'Flash Deals',
    description: "Today's limited-time offers. When the timer hits zero, they're gone.",
    photo: 'jordanFeet',
    match: (p) => p.flashDeal,
    defaultSort: 'discount',
  },
  {
    slug: 'vintage',
    label: 'Vintage Collection',
    description: 'Authentic pieces from the 70s, 80s, 90s and Y2K eras.',
    photo: 'shearlingRack',
    match: (p) => !!p.era,
  },
  {
    slug: 'bags-backpacks',
    label: 'Bags & Backpacks',
    description: 'Handbags, totes, crossbodies and everyday backpacks.',
    photo: 'gucciMarmont',
    match: (p) => BAG_TYPES.has(p.type),
  },
  {
    slug: 'watches',
    label: 'Watches',
    description: 'Pre-owned timepieces — chronographs, minimalist and smart.',
    photo: 'fossilChrono',
    match: (p) => p.type === 'watch',
  },
  {
    slug: 'jewelry',
    label: 'Jewelry',
    description: 'Necklaces, rings, earrings and bracelets with stories to tell.',
    photo: 'necklacesLayered',
    match: (p) => p.type === 'jewelry',
  },
  {
    slug: 'gaming',
    label: 'Gaming',
    description: 'Consoles, controllers, gaming PCs and monitors — tested and ready to play.',
    photo: 'gamingRoom',
    match: (p) => p.subcategories.some((s) => s === 'gaming-consoles' || s === 'gaming-accessories') || p.tags.includes('gaming'),
    defaultSort: 'popular',
  },
  {
    slug: 'shoes',
    label: 'Shoes & Sneakers',
    description: 'Sneakers, boots, heels and formal shoes across every department.',
    photo: 'af1Pastel',
    match: (p) => p.category === 'shoes',
  },
];

export function collectionDef(slug: string | null | undefined): CollectionDef | undefined {
  return COLLECTIONS.find((c) => c.slug === slug);
}

export interface ConditionDef {
  slug: Condition;
  label: string;
  description: string;
  /** Tailwind classes for the badge. Kept as whole literals so Tailwind can see them. */
  badge: string;
  dot: string;
}

export const CONDITIONS: ConditionDef[] = [
  {
    slug: 'brand-new',
    label: 'Brand New',
    description: 'Never worn, often with original tags or packaging.',
    badge: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
    dot: 'bg-emerald-500',
  },
  {
    slug: 'like-new',
    label: 'Like New',
    description: 'Worn once or twice. No visible signs of wear.',
    badge: 'bg-teal-50 text-teal-800 ring-teal-200',
    dot: 'bg-teal-500',
  },
  {
    slug: 'excellent',
    label: 'Excellent',
    description: 'Lightly worn with minimal signs of use. No flaws.',
    badge: 'bg-sky-50 text-sky-800 ring-sky-200',
    dot: 'bg-sky-500',
  },
  {
    slug: 'good',
    label: 'Good',
    description: 'Gently worn with minor signs of wear, described in the listing.',
    badge: 'bg-amber-50 text-amber-800 ring-amber-200',
    dot: 'bg-amber-500',
  },
  {
    slug: 'fair',
    label: 'Fair',
    description: 'Visible wear or small flaws, priced accordingly. Great for upcycling.',
    badge: 'bg-orange-50 text-orange-800 ring-orange-200',
    dot: 'bg-orange-500',
  },
];

export function conditionDef(slug: Condition): ConditionDef {
  return CONDITIONS.find((c) => c.slug === slug)!;
}

export const COLORS: Record<string, string> = {
  Black: '#111111',
  White: '#f8f8f6',
  Cream: '#f1ead8',
  Beige: '#e3d5b8',
  Grey: '#9ca3af',
  Charcoal: '#374151',
  Navy: '#1e2f4f',
  Blue: '#2f6fd6',
  'Light Blue': '#a9c8ef',
  Denim: '#4a6a94',
  Teal: '#127a74',
  Green: '#1f8a4c',
  Olive: '#5b6236',
  Khaki: '#bba77c',
  Yellow: '#f5c518',
  Lime: '#b8e62e',
  Orange: '#ee7a2a',
  Rust: '#b5532d',
  Red: '#d12a2a',
  Burgundy: '#6e1a2a',
  Pink: '#f2a7bf',
  Purple: '#6b2a7e',
  Brown: '#6b4226',
  Tan: '#c89a64',
  Camel: '#c19a6b',
  Gold: '#d4af37',
  Silver: '#c4c7cc',
  'Rose Gold': '#c98b7f',
  'Space Grey': '#5f6166',
  Graphite: '#41424c',
  Multi: 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #a855f7, #ef4444)',
};

export function color(name: string): ProductColor {
  return { name, hex: COLORS[name] ?? '#999999' };
}

/** Full size range per system — sizes the item isn't offered in are shown disabled. */
export const SIZE_RANGES: Record<SizeSystem, string[]> = {
  alpha: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  waist: ['W26', 'W28', 'W30', 'W32', 'W34', 'W36', 'W38'],
  'shoe-men': ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44', 'EU 45', 'EU 46'],
  'shoe-women': ['EU 36', 'EU 37', 'EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42'],
  'one-size': ['One Size'],
  // Electronics options are product-specific (storage, capacity…), so the selector uses the item's own list.
  variant: [],
};

/** Canonical order used when listing sizes in filters. */
export const SIZE_ORDER: string[] = [
  ...SIZE_RANGES.alpha,
  ...SIZE_RANGES.waist,
  ...Array.from(new Set([...SIZE_RANGES['shoe-women'], ...SIZE_RANGES['shoe-men']])),
  'One Size',
];

export type SortKey = 'featured' | 'relevance' | 'newest' | 'price-asc' | 'price-desc' | 'popular' | 'rating' | 'discount';

export const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: 'featured', label: 'Recommended' },
  { value: 'newest', label: 'Newest arrivals' },
  { value: 'popular', label: 'Most popular' },
  { value: 'rating', label: 'Customer rating' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'discount', label: 'Biggest discount' },
];

export const PRICE_BANDS: { label: string; min?: number; max?: number }[] = [
  { label: 'Under GH₵100', max: 100 },
  { label: 'GH₵100 – 250', min: 100, max: 250 },
  { label: 'GH₵250 – 500', min: 250, max: 500 },
  { label: 'GH₵500 – 1,000', min: 500, max: 1000 },
  { label: 'Over GH₵1,000', min: 1000 },
];
