import { Injectable } from '@angular/core';
import { SEED_STORES, seedOrders, seedProducts } from './seed-data';
import {
  BusinessDomainKey,
  CreateOrderDto,
  CreateProductDto,
  CreateStoreDto,
  OrderView,
  ProductView,
  StoreView,
  UpdateInventoryDto,
  UpdateSellerDomainsDto,
} from './models';

const DATA_KEY = 'thrifted.store.v2';

interface StoreState {
  stores: StoreView[];
  products: ProductView[];
  orders: OrderView[];
}

export interface Tenant {
  id: string;
  slug: string;
}

@Injectable({ providedIn: 'root' })
export class StoreDataService {
  private state: StoreState = this.load();

  // ---------- sellers ----------

  async listStores(): Promise<StoreView[]> {
    return structuredClone(this.state.stores);
  }

  async getStore(slug: string): Promise<StoreView> {
    const s = this.state.stores.find((x) => x.slug === slug);
    if (!s) throw new Error(`Store "${slug}" not found`);
    return structuredClone(s);
  }

  async createStore(dto: CreateStoreDto): Promise<StoreView> {
    if (this.state.stores.some((s) => s.slug === dto.slug)) {
      throw new Error('slug or customDomain is already in use');
    }
    if (dto.customDomain && this.state.stores.some((s) => s.customDomain === dto.customDomain)) {
      throw new Error('slug or customDomain is already in use');
    }
    const now = new Date().toISOString();
    const store: StoreView = {
      id: crypto.randomUUID(),
      name: dto.name,
      slug: dto.slug,
      customDomain: dto.customDomain ?? null,
      createdAt: now,
      updatedAt: now,
      domains: (['catalog', 'orders', 'payments'] as BusinessDomainKey[]).map((domain) => ({
        domain,
        enabled: true,
        deployed: false,
        endpoint: null,
        version: null,
        metadata: {},
        updatedAt: now,
      })),
    };
    this.state.stores = [store, ...this.state.stores];
    this.save();
    return structuredClone(store);
  }

  async updateDomains(storeId: string, dto: UpdateSellerDomainsDto): Promise<StoreView> {
    const store = this.state.stores.find((s) => s.id === storeId);
    if (!store) throw new Error(`Store ${storeId} not found`);
    const now = new Date().toISOString();
    for (const patch of dto.domains) {
      const d = store.domains.find((x) => x.domain === patch.domain);
      if (!d) continue;
      if (patch.enabled !== undefined) d.enabled = patch.enabled;
      if (patch.deployed !== undefined) d.deployed = patch.deployed;
      if (patch.endpoint !== undefined) d.endpoint = patch.endpoint;
      if (patch.version !== undefined) d.version = patch.version;
      if (patch.metadata !== undefined) d.metadata = patch.metadata;
      d.updatedAt = now;
    }
    store.updatedAt = now;
    this.save();
    return structuredClone(store);
  }

  // ---------- catalog ----------

  async listProducts(tenant: Tenant): Promise<ProductView[]> {
    return structuredClone(this.state.products.filter((p) => p.sellerId === tenant.id));
  }

  async createProduct(tenant: Tenant, dto: CreateProductDto): Promise<ProductView> {
    if (dto.sku && this.state.products.some((p) => p.sellerId === tenant.id && p.sku === dto.sku)) {
      throw new Error(`sku "${dto.sku}" already exists for this seller`);
    }
    const now = new Date().toISOString();
    const product: ProductView = {
      id: crypto.randomUUID(),
      sellerId: tenant.id,
      sku: dto.sku ?? null,
      name: dto.name,
      description: dto.description ?? null,
      priceCents: dto.priceCents,
      currency: (dto.currency ?? 'USD').toUpperCase(),
      stock: dto.stock ?? 0,
      createdAt: now,
      updatedAt: now,
    };
    this.state.products = [product, ...this.state.products];
    this.save();
    return structuredClone(product);
  }

  async updateInventory(tenant: Tenant, productId: string, dto: UpdateInventoryDto): Promise<ProductView> {
    const p = this.state.products.find((x) => x.id === productId && x.sellerId === tenant.id);
    if (!p) throw new Error(`Product ${productId} not found for this seller`);
    const next = dto.stock !== undefined ? dto.stock : p.stock + (dto.delta ?? 0);
    if (next < 0) throw new Error('Insufficient stock for this change');
    p.stock = next;
    p.updatedAt = new Date().toISOString();
    this.save();
    return structuredClone(p);
  }

  // ---------- orders ----------

  async listOrders(tenant: Tenant): Promise<OrderView[]> {
    return structuredClone(this.state.orders.filter((o) => o.sellerId === tenant.id));
  }

  async createOrder(tenant: Tenant, dto: CreateOrderDto): Promise<OrderView> {
    for (const item of dto.items) {
      const p = this.state.products.find((x) => x.id === item.productId && x.sellerId === tenant.id);
      if (!p) throw new Error('One of the pieces is no longer in this shop.');
      if (p.stock < item.quantity) throw new Error(`Only ${p.stock} left of ${p.name}.`);
    }
    const now = new Date().toISOString();
    const order: OrderView = {
      id: crypto.randomUUID(),
      sellerId: tenant.id,
      status: 'placed',
      customerEmail: dto.customerEmail ?? null,
      totalCents: dto.items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0),
      currency: (dto.currency ?? 'USD').toUpperCase(),
      createdAt: now,
      items: dto.items.map((i) => ({ ...i })),
    };
    for (const item of dto.items) {
      const p = this.state.products.find((x) => x.id === item.productId)!;
      p.stock -= item.quantity;
      p.updatedAt = now;
    }
    this.state.orders = [order, ...this.state.orders];
    this.save();
    return structuredClone(order);
  }

  resetStoreData(): void {
    this.state = this.seed();
    this.save();
  }

  private seed(): StoreState {
    return { stores: structuredClone(SEED_STORES), products: seedProducts(), orders: seedOrders() };
  }

  private load(): StoreState {
    try {
      const raw = localStorage.getItem(DATA_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoreState;
        if (Array.isArray(parsed.stores) && Array.isArray(parsed.products) && Array.isArray(parsed.orders)) {
          return parsed;
        }
      }
    } catch {
      // ignore unreadable storage
    }
    return this.seed();
  }

  private save(): void {
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(this.state));
    } catch {
      // storage may be unavailable
    }
  }
}
