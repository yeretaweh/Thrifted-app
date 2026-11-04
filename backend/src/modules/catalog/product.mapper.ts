import { Category, Prisma, Product, ProductColor, ProductImage, ProductSpec, ProductVariant } from '@prisma/client';
import { toApi } from '../../common/enums';
import { fromMinor } from '../../common/money';

export const productInclude = {
  images: { orderBy: { position: 'asc' } },
  variants: { orderBy: { position: 'asc' } },
  colors: { orderBy: { position: 'asc' } },
  specs: { orderBy: { position: 'asc' } },
  category: true,
  subcategories: { include: { category: true } },
} satisfies Prisma.ProductInclude;

export type ProductWithRelations = Product & {
  images: ProductImage[];
  variants: ProductVariant[];
  colors: ProductColor[];
  specs: ProductSpec[];
  category: Category;
  subcategories: { category: Category }[];
};

/** API shape of a listing (matches the storefront's `Product` model). Amounts are in cedis. */
export function toProductDto(p: ProductWithRelations) {
  return {
    id: p.id,
    title: p.title,
    brand: p.brand,
    model: p.model ?? undefined,
    department: p.department,
    category: p.category.slug,
    subcategories: p.subcategories.map((s) => s.category.slug),
    type: p.type,
    description: p.description,
    price: fromMinor(p.priceMinor),
    originalPrice: p.compareAtMinor ? fromMinor(p.compareAtMinor) : undefined,
    currency: p.currency,
    condition: toApi(p.condition),
    conditionNote: p.conditionNote,
    sizeSystem: toApi(p.sizeSystem),
    optionLabel: p.optionLabel,
    sizes: p.variants.map((v) => ({ label: v.label, stock: v.stock })),
    totalStock: p.totalStock,
    colors: p.colors.map((c) => ({ name: c.name, hex: c.hex })),
    images: p.images.map((i) => ({ url: i.url, card: i.cardUrl, thumb: i.thumbUrl, alt: i.alt, storageKey: i.storageKey ?? undefined })),
    sellerId: p.sellerId,
    material: p.material,
    era: p.era ?? undefined,
    tags: p.tags,
    specs: p.specs.map((s) => ({ label: s.label, value: s.value, key: s.key ?? undefined })),
    warranty: p.warranty ?? undefined,
    status: p.status,
    moderationNote: p.moderationNote ?? undefined,
    flashDeal: p.flashDeal,
    popularity: p.popularity,
    rating: Math.round(p.ratingAvg * 10) / 10,
    reviewCount: p.ratingCount,
    listedAt: p.listedAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export type ProductDto = ReturnType<typeof toProductDto>;

/** Lower-cased search document stored on the row and trigram-indexed. */
export function searchDocument(p: {
  title: string;
  brand: string;
  type: string;
  model?: string | null;
  categoryName: string;
  subcategoryNames: string[];
  tags: string[];
  colors: string[];
  era?: string | null;
  material: string;
  specs: { value: string }[];
  description: string;
}): string {
  return [
    p.title, p.brand, p.type, p.model ?? '', p.categoryName, ...p.subcategoryNames, ...p.tags, ...p.colors,
    p.era ? `${p.era} vintage` : '', p.material, ...p.specs.map((s) => s.value), p.description,
  ]
    .join(' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
