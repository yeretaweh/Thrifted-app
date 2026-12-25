/** JetStream stream that captures every Thrifted domain event. */
export const THRIFTED_STREAM = 'THRIFTED';
export const THRIFTED_STREAM_SUBJECTS = ['sellers.>', 'catalog.>', 'orders.>'] as const;

/** NATS subject constants shared by all domains. */
export const NatsSubjects = {
  sellers: {
    storeCreated: 'sellers.store.created',
    domainsUpdated: 'sellers.domains.updated',
  },
  catalog: {
    productCreated: 'catalog.product.created',
    inventoryUpdated: 'catalog.inventory.updated',
  },
  orders: {
    orderPlaced: 'orders.order.placed',
  },
} as const;

/** Envelope wrapping every event published on NATS. */
export interface DomainEvent<T> {
  id: string;
  type: string;
  occurredAt: string;
  sellerId: string;
  data: T;
}

export type BusinessDomainKey = 'catalog' | 'orders' | 'payments';
export const BUSINESS_DOMAIN_KEYS: readonly BusinessDomainKey[] = ['catalog', 'orders', 'payments'];

export interface StoreCreatedEventData {
  id: string;
  slug: string;
  name: string;
  customDomain: string | null;
}

export interface SellerDomainDeployment {
  domain: BusinessDomainKey;
  enabled: boolean;
  deployed: boolean;
  endpoint: string | null;
  version: string | null;
}

export interface DomainsUpdatedEventData {
  sellerId: string;
  slug: string;
  domains: SellerDomainDeployment[];
}

export interface ProductCreatedEventData {
  id: string;
  sellerId: string;
  sku: string | null;
  name: string;
  priceCents: number;
  currency: string;
  stock: number;
}

export interface OrderItemData {
  productId: string;
  quantity: number;
  unitPriceCents: number;
}

export interface OrderPlacedEventData {
  orderId: string;
  sellerId: string;
  items: OrderItemData[];
  totalCents: number;
  currency: string;
}
