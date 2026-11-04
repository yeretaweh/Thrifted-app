/**
 * Database enums are snake_case (`out_for_delivery`); the API uses kebab-case
 * (`out-for-delivery`) to match the storefront. Convert at the boundary only.
 */
export const toApi = <T extends string>(v: T): string => v.replace(/_/g, '-');
export const fromApi = <T extends string>(v: string): T => v.replace(/-/g, '_') as T;

export const API_CONDITIONS = ['brand-new', 'like-new', 'excellent', 'good', 'fair'] as const;
export const API_DEPARTMENTS = ['men', 'women', 'unisex', 'tech'] as const;
export const API_SIZE_SYSTEMS = ['alpha', 'waist', 'shoe-men', 'shoe-women', 'one-size', 'variant'] as const;
export const API_SHIPMENT_STATUSES = ['processing', 'shipped', 'out-for-delivery', 'delivered', 'cancelled'] as const;
export const SORT_KEYS = ['featured', 'relevance', 'newest', 'price-asc', 'price-desc', 'popular', 'rating', 'discount'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
