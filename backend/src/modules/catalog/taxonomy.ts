import { SizeSystem } from '@prisma/client';

/**
 * Marketplace rules shared with the storefront (`src/app/data/taxonomy.ts`).
 * Category names live in the database; these are the fixed vocabularies the
 * API validates against.
 */
export const COLORS: Record<string, string> = {
  Black: '#111111', White: '#f8f8f6', Cream: '#f1ead8', Beige: '#e3d5b8', Grey: '#9ca3af', Charcoal: '#374151',
  Navy: '#1e2f4f', Blue: '#2f6fd6', 'Light Blue': '#a9c8ef', Denim: '#4a6a94', Teal: '#127a74', Green: '#1f8a4c',
  Olive: '#5b6236', Khaki: '#bba77c', Yellow: '#f5c518', Lime: '#b8e62e', Orange: '#ee7a2a', Rust: '#b5532d',
  Red: '#d12a2a', Burgundy: '#6e1a2a', Pink: '#f2a7bf', Purple: '#6b2a7e', Brown: '#6b4226', Tan: '#c89a64',
  Camel: '#c19a6b', Gold: '#d4af37', Silver: '#c4c7cc', 'Rose Gold': '#c98b7f', 'Space Grey': '#5f6166',
  Graphite: '#41424c', Multi: 'conic-gradient(#ef4444, #f59e0b, #10b981, #3b82f6, #a855f7, #ef4444)',
};

export const colorHex = (name: string): string => COLORS[name] ?? '#999999';

/** Sizes each fashion system may use. Electronics (`variant`) options are free text, e.g. "256GB". */
export const SIZE_RANGES: Record<SizeSystem, string[] | null> = {
  alpha: ['XS', 'S', 'M', 'L', 'XL', 'XXL'],
  waist: ['W26', 'W28', 'W30', 'W32', 'W34', 'W36', 'W38'],
  shoe_men: ['EU 39', 'EU 40', 'EU 41', 'EU 42', 'EU 43', 'EU 44', 'EU 45', 'EU 46'],
  shoe_women: ['EU 36', 'EU 37', 'EU 38', 'EU 39', 'EU 40', 'EU 41', 'EU 42'],
  one_size: ['One Size'],
  variant: null,
};

export const SIZE_ORDER: string[] = [
  ...SIZE_RANGES.alpha!,
  ...SIZE_RANGES.waist!,
  ...Array.from(new Set([...SIZE_RANGES.shoe_women!, ...SIZE_RANGES.shoe_men!])),
  'One Size',
];

export const sizeRank = (label: string): number => {
  const i = SIZE_ORDER.indexOf(label);
  return i === -1 ? SIZE_ORDER.length : i;
};

export const BAG_TYPES = ['backpack', 'handbag', 'tote', 'crossbody', 'shoulder-bag'];

export const COLLECTIONS = ['new-arrivals', 'trending', 'deals', 'flash-deals', 'vintage', 'bags-backpacks', 'watches', 'jewelry', 'gaming', 'shoes'] as const;
export type CollectionSlug = (typeof COLLECTIONS)[number];

/** Collections read best in a particular order when the shopper hasn't chosen one. */
export const COLLECTION_DEFAULT_SORT: Partial<Record<CollectionSlug, string>> = {
  'new-arrivals': 'newest',
  trending: 'popular',
  deals: 'discount',
  'flash-deals': 'discount',
  gaming: 'popular',
};

/** Search words that mean a department rather than a product attribute. */
export const DEPT_WORDS: Record<string, 'men' | 'women' | 'unisex' | 'tech'> = {
  men: 'men', mens: 'men', "men's": 'men', man: 'men', male: 'men',
  women: 'women', womens: 'women', "women's": 'women', woman: 'women', ladies: 'women', female: 'women',
  unisex: 'unisex',
  tech: 'tech', electronics: 'tech', gadgets: 'tech',
};

/** Normalised keys for technical specs so electronics can be filtered by RAM, storage, screen size… */
export function specKey(label: string): string | null {
  const l = label.toLowerCase();
  if (/\b(ram|memory)\b/.test(l)) return 'ram';
  if (/storage|ssd|hdd|rom/.test(l)) return 'storage';
  if (/screen|display/.test(l)) return 'screen-size';
  if (/capacity|volume|litre|liter/.test(l)) return 'capacity';
  if (/power|watt|voltage/.test(l)) return 'power';
  if (/processor|cpu|chip/.test(l)) return 'processor';
  if (/battery/.test(l)) return 'battery';
  if (/model/.test(l)) return 'model';
  if (/resolution/.test(l)) return 'resolution';
  return null;
}
