import { Injectable, computed, inject, signal } from '@angular/core';
import { StoreDataService } from './store-data.service';
import { DEFAULT_PERSONA, SEED_LOOKS, PERSONAS, StorePersona } from './seed-data';
import {
  BagLine,
  CreateOrderDto,
  CreateProductDto,
  CreateStoreDto,
  Motif,
  OrderView,
  ProductLook,
  ProductView,
  StoreView,
  UpdateInventoryDto,
  UpdateSellerDomainsDto,
} from './models';

const BAG_KEY = 'thrifted.bag.v1';
const STORE_KEY = 'thrifted.store.v1';

const CATEGORY_RULES: Array<[RegExp, string, Motif]> = [
  [/coat|jacket|parka|trench|shell/i, 'Outerwear', 'jacket'],
  [/dress|slip|gown/i, 'Dresses', 'dress'],
  [/jean|denim|trouser|pant/i, 'Denim', 'denim'],
  [/knit|cardigan|sweater|wool cap|beanie/i, 'Knitwear', 'knit'],
  [/sneaker|shoe|boot|loafer|gazelle/i, 'Footwear', 'sneaker'],
  [/bag|tote|purse/i, 'Bags', 'bag'],
  [/watch/i, 'Accessories', 'watch'],
  [/scarf|cap|hat|belt/i, 'Accessories', 'scarf'],
  [/lamp|mug|ceramic|vase|stoneware/i, 'Home', 'lamp'],
  [/shirt|tee|top|blouse/i, 'Tops', 'shirt'],
];

const PALETTES: Array<[string, string, string]> = [
  ['#c8a27a', '#8c6239', '#f6efe6'],
  ['#6f8a9c', '#3d5566', '#eef2f4'],
  ['#2f5d50', '#1d3a32', '#e6efe9'],
  ['#b4552d', '#74341b', '#f8e9df'],
  ['#4d6a8f', '#2c4260', '#edf1f6'],
  ['#b08968', '#6e4f33', '#f6efe6'],
];

const CONDITIONS = ['Deadstock', 'Excellent', 'Good', 'Loved'];

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

export function lookFor(p: ProductView): ProductLook {
  const seeded = SEED_LOOKS[p.id];
  if (seeded) return seeded;
  const text = `${p.name} ${p.description ?? ''}`;
  const rule = CATEGORY_RULES.find(([re]) => re.test(text));
  const condition = CONDITIONS.find((c) => new RegExp(c, 'i').test(text)) ?? 'Pre-loved';
  return {
    category: rule?.[1] ?? 'Curated',
    condition,
    motif: rule?.[2] ?? 'shirt',
    palette: PALETTES[hash(p.id) % PALETTES.length],
    image: null,
  };
}

export function personaFor(store: StoreView | null): StorePersona {
  if (!store) return DEFAULT_PERSONA;
  return PERSONAS[store.slug] ?? DEFAULT_PERSONA;
}

export function hostFor(store: StoreView): string {
  return store.customDomain ?? `${store.slug}.thrifted.localhost`;
}

/** Reads the size from the listing text when the seller wrote one, otherwise "One size". */
export function sizeFor(p: ProductView): string {
  const text = `${p.name} ${p.description ?? ''}`;
  const waist = text.match(/waist\s*(\d{2})(?:,?\s*inseam\s*(\d{2}))?/i);
  if (waist) return waist[2] ? `W${waist[1]} / L${waist[2]}` : `W${waist[1]}`;
  const sized = text.match(/\bsize\s*([a-z0-9.]+)/i);
  if (sized) return sized[1].toUpperCase();
  const tailored = text.match(/waist,\s*(\d{2})/i);
  if (tailored) return `W${tailored[1]}`;
  return 'One size';
}

export function money(cents: number, currency = 'USD'): string {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

@Injectable({ providedIn: 'root' })
export class ShopStore {
  readonly data = inject(StoreDataService);

  readonly stores = signal<StoreView[]>([]);
  readonly activeSlug = signal<string | null>(null);
  readonly products = signal<ProductView[]>([]);
  readonly orders = signal<OrderView[]>([]);
  readonly loading = signal(true);
  readonly productsLoading = signal(false);
  readonly error = signal<string | null>(null);

  readonly bagOpen = signal(false);
  readonly quickViewId = signal<string | null>(null);
  readonly switcherOpen = signal(false);

  /** Bags are kept per shop so switching shops never mixes them. */
  private readonly bags = signal<Record<string, BagLine[]>>(this.readBags());

  readonly activeStore = computed(() => {
    const slug = this.activeSlug();
    return this.stores().find((s) => s.slug === slug) ?? this.stores()[0] ?? null;
  });

  readonly persona = computed(() => personaFor(this.activeStore()));

  readonly bag = computed<BagLine[]>(() => {
    const s = this.activeStore();
    return s ? (this.bags()[s.id] ?? []) : [];
  });

  readonly bagCount = computed(() => this.bag().reduce((n, l) => n + l.quantity, 0));

  readonly bagLines = computed(() =>
    this.bag()
      .map((line) => {
        const product = this.products().find((p) => p.id === line.productId);
        return product ? { ...line, product } : null;
      })
      .filter((l): l is BagLine & { product: ProductView } => l !== null),
  );

  readonly bagTotal = computed(() =>
    this.bagLines().reduce((sum, l) => sum + l.quantity * l.product.priceCents, 0),
  );

  readonly quickView = computed(() => this.products().find((p) => p.id === this.quickViewId()) ?? null);

  private booted: Promise<void> | null = null;

  boot(): Promise<void> {
    if (!this.booted) this.booted = this.loadStores();
    return this.booted;
  }

  async loadStores(preferSlug?: string): Promise<void> {
    this.loading.set(true);
    try {
      const stores = await this.data.listStores();
      this.stores.set(stores);
      const saved = preferSlug ?? this.activeSlug() ?? this.readStore();
      const next = stores.find((s) => s.slug === saved) ?? stores[0] ?? null;
      this.activeSlug.set(next?.slug ?? null);
      if (next) await this.loadSellerData(next);
      this.error.set(null);
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Could not load shops.');
    } finally {
      this.loading.set(false);
    }
  }

  async selectStore(slug: string): Promise<void> {
    const store = this.stores().find((s) => s.slug === slug);
    if (!store) return;
    this.activeSlug.set(slug);
    this.quickViewId.set(null);
    this.switcherOpen.set(false);
    try {
      localStorage.setItem(STORE_KEY, slug);
    } catch {
      /* ignore */
    }
    await this.loadSellerData(store);
  }

  private async loadSellerData(store: StoreView): Promise<void> {
    this.productsLoading.set(true);
    const tenant = { id: store.id, slug: store.slug };
    try {
      const [products, orders] = await Promise.all([
        this.data.listProducts(tenant),
        this.data.listOrders(tenant).catch(() => [] as OrderView[]),
      ]);
      if (this.activeStore()?.id !== store.id) return;
      this.products.set(products);
      this.orders.set(orders);
      this.pruneBag(store.id, products);
    } catch (err) {
      this.products.set([]);
      this.error.set(err instanceof Error ? err.message : 'Could not load this shop.');
    } finally {
      this.productsLoading.set(false);
    }
  }

  async refreshProducts(): Promise<void> {
    const store = this.activeStore();
    if (!store) return;
    const products = await this.data.listProducts({ id: store.id, slug: store.slug });
    this.products.set(products);
  }

  async refreshOrders(): Promise<void> {
    const store = this.activeStore();
    if (!store) return;
    this.orders.set(await this.data.listOrders({ id: store.id, slug: store.slug }));
  }

  // ---------- bag ----------

  quantityInBag(productId: string): number {
    return this.bag().find((l) => l.productId === productId)?.quantity ?? 0;
  }

  addToBag(product: ProductView, qty = 1): boolean {
    const store = this.activeStore();
    if (!store || product.sellerId !== store.id) return false;
    const current = this.quantityInBag(product.id);
    if (current + qty > product.stock) return false;
    const lines = [...this.bag()];
    const idx = lines.findIndex((l) => l.productId === product.id);
    if (idx >= 0) lines[idx] = { ...lines[idx], quantity: lines[idx].quantity + qty };
    else lines.push({ productId: product.id, quantity: qty });
    this.writeBag(store.id, lines);
    return true;
  }

  setQuantity(productId: string, quantity: number): void {
    const store = this.activeStore();
    if (!store) return;
    const product = this.products().find((p) => p.id === productId);
    const max = product?.stock ?? 0;
    const q = Math.max(0, Math.min(quantity, max));
    let lines = this.bag().filter((l) => l.productId !== productId);
    if (q > 0) lines = [...lines, { productId, quantity: q }];
    this.writeBag(store.id, lines);
  }

  clearBag(): void {
    const store = this.activeStore();
    if (store) this.writeBag(store.id, []);
  }

  async checkout(email: string): Promise<OrderView> {
    const store = this.activeStore();
    if (!store) throw new Error('Choose a shop first.');
    const lines = this.bagLines();
    if (lines.length === 0) throw new Error('Your bag is empty.');
    const dto: CreateOrderDto = {
      customerEmail: email.trim() || null,
      currency: lines[0].product.currency,
      items: lines.map((l) => ({
        productId: l.product.id,
        quantity: l.quantity,
        unitPriceCents: l.product.priceCents,
      })),
    };
    const order = await this.data.createOrder({ id: store.id, slug: store.slug }, dto);
    this.writeBag(store.id, []);
    await this.refreshProducts();
    this.orders.update((list) => [order, ...list]);
    return order;
  }

  // ---------- studio ----------

  async createStore(dto: CreateStoreDto): Promise<StoreView> {
    const store = await this.data.createStore(dto);
    this.stores.update((list) => [store, ...list.filter((s) => s.id !== store.id)]);
    await this.selectStore(store.slug);
    return store;
  }

  async saveDomains(dto: UpdateSellerDomainsDto): Promise<StoreView> {
    const store = this.activeStore();
    if (!store) throw new Error('Choose a shop first.');
    const updated = await this.data.updateDomains(store.id, dto);
    this.replaceStore(updated);
    return updated;
  }

  async addProduct(dto: CreateProductDto): Promise<ProductView> {
    const store = this.activeStore();
    if (!store) throw new Error('Choose a shop first.');
    const product = await this.data.createProduct({ id: store.id, slug: store.slug }, dto);
    this.products.update((list) => [product, ...list]);
    return product;
  }

  async adjustInventory(productId: string, dto: UpdateInventoryDto): Promise<ProductView> {
    const store = this.activeStore();
    if (!store) throw new Error('Choose a shop first.');
    const product = await this.data.updateInventory({ id: store.id, slug: store.slug }, productId, dto);
    this.products.update((list) => list.map((p) => (p.id === product.id ? product : p)));
    return product;
  }

  async resetStoreData(): Promise<void> {
    this.data.resetStoreData();
    this.bags.set({});
    this.persistBags();
    await this.loadStores();
  }

  private replaceStore(updated: StoreView): void {
    this.stores.update((list) => list.map((s) => (s.id === updated.id ? updated : s)));
  }

  private pruneBag(sellerId: string, products: ProductView[]): void {
    const lines = this.bags()[sellerId] ?? [];
    const kept = lines
      .map((l) => {
        const p = products.find((x) => x.id === l.productId);
        if (!p || p.stock <= 0) return null;
        return { ...l, quantity: Math.min(l.quantity, p.stock) };
      })
      .filter((l): l is BagLine => l !== null);
    if (kept.length !== lines.length || kept.some((l, i) => l.quantity !== lines[i]?.quantity)) {
      this.writeBag(sellerId, kept);
    }
  }

  private writeBag(sellerId: string, lines: BagLine[]): void {
    this.bags.update((all) => ({ ...all, [sellerId]: lines }));
    this.persistBags();
  }

  private persistBags(): void {
    try {
      localStorage.setItem(BAG_KEY, JSON.stringify(this.bags()));
    } catch {
      /* ignore */
    }
  }

  private readBags(): Record<string, BagLine[]> {
    try {
      const raw = localStorage.getItem(BAG_KEY);
      if (raw) return JSON.parse(raw) as Record<string, BagLine[]>;
    } catch {
      /* ignore */
    }
    return {};
  }

  private readStore(): string | null {
    try {
      return localStorage.getItem(STORE_KEY);
    } catch {
      return null;
    }
  }
}
