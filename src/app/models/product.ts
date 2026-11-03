export type Department = 'men' | 'women' | 'unisex' | 'tech';

export type Condition = 'brand-new' | 'like-new' | 'excellent' | 'good' | 'fair';

/**
 * Which measurement system a product is sized in. Drives the size selector and size guide.
 * `variant` is for electronics: options like storage or capacity instead of clothing sizes.
 */
export type SizeSystem = 'alpha' | 'waist' | 'shoe-men' | 'shoe-women' | 'one-size' | 'variant';

export interface SizeStock {
  label: string;
  stock: number;
}

export interface ProductColor {
  name: string;
  hex: string;
}

export interface ProductSpec {
  label: string;
  value: string;
}

export interface ProductImage {
  /** Large image for the product page gallery. */
  url: string;
  /** Medium image for product cards. */
  card: string;
  thumb: string;
  alt: string;
}

export interface Product {
  id: string;
  title: string;
  brand: string;
  department: Department;
  /** Category slug, e.g. `hoodies-sweatshirts`. */
  category: string;
  /** Finer-grained item type used by collections (watch, backpack, sneakers...). */
  type: string;
  description: string;
  price: number;
  /** Price before markdown. Only set when the item is discounted. */
  originalPrice?: number;
  condition: Condition;
  /** Seller's own note about wear or flaws; empty when there's nothing to add. */
  conditionNote: string;
  sizeSystem: SizeSystem;
  /** Only the sizes this item is offered in; stock already reflects purchases. */
  sizes: SizeStock[];
  colors: ProductColor[];
  images: ProductImage[];
  sellerId: string;
  material: string;
  /** Decade for vintage pieces, e.g. `90s`. */
  era?: string;
  tags: string[];
  /** Electronics subcategories this item belongs to (an iPhone is both `smartphones` and `iphones`). */
  subcategories: string[];
  /** Technical specifications shown on the product page. */
  specs: ProductSpec[];
  warranty?: string;
  /** What the size selector is called for this item ("Size", "Storage", "Capacity"...). */
  optionLabel: string;
  /** Listed by a seller through Seller Hub rather than part of the seed catalog. */
  custom?: boolean;
  listedAt: Date;
  popularity: number;
  flashDeal: boolean;
  rating: number;
  reviewCount: number;
}

export interface Seller {
  id: string;
  name: string;
  owner: string;
  avatar: string;
  banner: string;
  location: string;
  bio: string;
  specialty: string;
  rating: number;
  sales: number;
  joined: number;
  responseTime: string;
  verified: boolean;
  /** Which part of the marketplace the shop sells in. */
  focus?: 'fashion' | 'tech';
  /** Created through seller registration rather than seeded. */
  custom?: boolean;
}

export interface Review {
  id: string;
  productId: string;
  author: string;
  rating: number;
  title: string;
  body: string;
  size?: string;
  createdAt: Date;
  verified: boolean;
}

export interface Look {
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  image: string;
  productIds: string[];
}
