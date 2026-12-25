export type BusinessDomainKey = 'catalog' | 'orders' | 'payments';
export const BUSINESS_DOMAIN_KEYS: readonly BusinessDomainKey[] = ['catalog', 'orders', 'payments'];

export interface CreateStoreDto {
  name: string;
  slug: string;
  customDomain?: string | null;
}

export interface UpdateSellerDomainDto {
  domain: BusinessDomainKey;
  enabled?: boolean;
  deployed?: boolean;
  endpoint?: string | null;
  version?: string | null;
  metadata?: Record<string, unknown>;
}

export interface UpdateSellerDomainsDto {
  domains: UpdateSellerDomainDto[];
}

export interface SellerDomainView {
  domain: BusinessDomainKey;
  enabled: boolean;
  deployed: boolean;
  endpoint: string | null;
  version: string | null;
  metadata: Record<string, unknown>;
  updatedAt: string;
}

export interface StoreView {
  id: string;
  name: string;
  slug: string;
  customDomain: string | null;
  createdAt: string;
  updatedAt: string;
  domains: SellerDomainView[];
}

export interface CreateProductDto {
  name: string;
  description?: string | null;
  sku?: string | null;
  priceCents: number;
  currency?: string;
  stock?: number;
}

export interface UpdateInventoryDto {
  stock?: number;
  delta?: number;
}

export interface ProductView {
  id: string;
  sellerId: string;
  sku: string | null;
  name: string;
  description: string | null;
  priceCents: number;
  currency: string;
  stock: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateOrderItemDto {
  productId: string;
  quantity: number;
  unitPriceCents: number;
}

export interface CreateOrderDto {
  customerEmail?: string | null;
  currency?: string;
  items: CreateOrderItemDto[];
}

export type OrderStatus = 'placed' | 'cancelled' | 'fulfilled';

export interface OrderView {
  id: string;
  sellerId: string;
  status: OrderStatus;
  customerEmail: string | null;
  totalCents: number;
  currency: string;
  createdAt: string;
  items: Array<{ productId: string; quantity: number; unitPriceCents: number }>;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  service: string;
  database: 'up' | 'down';
  nats: 'up' | 'down';
  timestamp: string;
}


/** Presentation details for a product: category, condition and artwork. */
export interface ProductLook {
  category: string;
  condition: string;
  image: string | null;
  motif: Motif;
  palette: [string, string, string];
}

export type Motif = 'jacket' | 'dress' | 'denim' | 'knit' | 'sneaker' | 'bag' | 'watch' | 'lamp' | 'shirt' | 'scarf';

export interface BagLine {
  productId: string;
  quantity: number;
}
