import { computed, inject, Injectable, signal } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Condition, Department, Product } from '../models/product';
import { categoryLabel, collectionDef, CONDITIONS, SIZE_ORDER, SortKey, subcategoryDef } from '../data/taxonomy';

/** A listing as the API sends it (dates as ISO strings). */
export type ProductDto = Omit<Product, 'listedAt'> & { listedAt: string };

export const toProduct = (p: ProductDto): Product => ({ ...p, listedAt: new Date(p.listedAt) });

export type StockStatus = 'in-stock' | 'low' | 'sold-out';

export interface ProductQuery {
  // Scope: where the shopper is browsing.
  dept?: Department;
  category?: string;
  /** Electronics subcategory, e.g. `iphones`. */
  sub?: string;
  collection?: string;
  sellerId?: string;
  q?: string;
  // Refinements: what they have filtered on.
  categories?: string[];
  departments?: Department[];
  sizes?: string[];
  colors?: string[];
  brands?: string[];
  conditions?: Condition[];
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  onSale?: boolean;
  sort?: SortKey;
}

export interface FacetValue {
  value: string;
  label: string;
  count: number;
}

export interface Facets {
  categories: FacetValue[];
  departments: FacetValue[];
  sizes: FacetValue[];
  colors: (FacetValue & { hex: string })[];
  brands: FacetValue[];
  conditions: FacetValue[];
  priceRange: { min: number; max: number };
}

export interface QueryResult {
  items: Product[];
  facets: Facets;
  /** Number of items in scope before refinements, for "x of y" copy. */
  scopeTotal: number;
}

export interface Suggestions {
  products: Product[];
  categories: { label: string; dept: Department; slug: string; sub?: string }[];
  brands: string[];
}

type FacetKey = 'categories' | 'departments' | 'sizes' | 'colors' | 'brands' | 'conditions' | 'price';

const DEPT_WORDS: Record<string, Department> = {
  men: 'men', mens: 'men', "men's": 'men', man: 'men', male: 'men',
  women: 'women', womens: 'women', "women's": 'women', woman: 'women', ladies: 'women', female: 'women',
  unisex: 'unisex',
  tech: 'tech', electronics: 'tech', gadgets: 'tech',
};

const DEPT_LABELS: Record<Department, string> = { men: 'Men', women: 'Women', unisex: 'Unisex', tech: 'Tech & Electronics' };

/** 1 for an exact substring match, 0.6 for a singular/plural stem match, 0 for none. */
function matchQuality(field: string, token: string): number {
  if (field.includes(token)) return 1;
  if (token.length > 4 && token.endsWith('es') && field.includes(token.slice(0, -2))) return 0.6;
  return token.length > 3 && token.endsWith('s') && field.includes(token.slice(0, -1)) ? 0.6 : 0;
}

/** Known clothing/shoe sizes in canonical order; electronics options after them. */
function sizeRank(size: string): number {
  const i = SIZE_ORDER.indexOf(size);
  return i === -1 ? SIZE_ORDER.length : i;
}

function tokenMatches(field: string, token: string): boolean {
  return matchQuality(field, token) > 0;
}

export interface ServerQueryResult extends QueryResult {
  total: number;
  page: number;
  totalPages: number;
}

/**
 * The catalogue, served by the API.
 *
 * - Search, filtering, facets and pagination for the Shop page run on the
 *   server (`search()`, `suggestRemote()`), over every live listing.
 * - A snapshot of live listings (`GET /products/catalog`, ETag-cached) backs
 *   the instant, synchronous lookups used by product cards, rails, the bag
 *   and recommendations (`findById`, `query`, `related`).
 * - Listings fetched individually (`load`) — fresher stock, or a seller's own
 *   paused listing — override the snapshot.
 */
@Injectable({ providedIn: 'root' })
export class ProductService {
  private readonly api = inject(Api);
  private readonly catalog = signal<Product[]>([]);
  private readonly fetched = signal<Map<string, Product>>(new Map());
  readonly loadError = signal<string | null>(null);
  /** Resolves when the first snapshot has loaded (or failed — the app still starts). */
  readonly ready: Promise<void> = this.reload();

  /** The live public catalog. */
  readonly products = computed<Product[]>(() => {
    const extra = this.fetched();
    return this.catalog()
      .map((p) => extra.get(p.id) ?? p)
      .filter((p) => !p.status || p.status === 'active');
  });

  private readonly byIdMap = computed(() => {
    const m = new Map(this.catalog().map((p) => [p.id, p]));
    for (const [id, p] of this.fetched()) m.set(id, p);
    return m;
  });

  readonly brands = computed(() => Array.from(new Set(this.products().map((p) => p.brand))).sort((a, b) => a.localeCompare(b)));

  async reload(): Promise<void> {
    try {
      const list = await this.api.get<ProductDto[]>('/products/catalog');
      this.catalog.set(list.map(toProduct));
      this.loadError.set(null);
    } catch (err) {
      this.loadError.set(ApiError.from(err).message);
    }
  }

  getAll(): Product[] {
    return this.products();
  }

  /** Any listing we know about, including ones loaded individually (e.g. a seller's paused item). */
  findById(id: string): Product | null {
    return this.byIdMap().get(id) ?? null;
  }

  findMany(ids: string[]): Product[] {
    return ids.map((id) => this.findById(id)).filter((p): p is Product => !!p && (!p.status || p.status === 'active'));
  }

  /** Fresh copy from the API (current stock); cached so synchronous lookups see it too. Null if it doesn't exist. */
  async load(id: string): Promise<Product | null> {
    try {
      const p = toProduct(await this.api.get<ProductDto>(`/products/${encodeURIComponent(id)}`));
      this.remember(p);
      return p;
    } catch (err) {
      if (ApiError.from(err).status === 404) {
        this.fetched.update((m) => {
          const next = new Map(m);
          next.delete(id);
          return next;
        });
        this.catalog.update((list) => list.filter((p) => p.id !== id));
        return null;
      }
      throw err;
    }
  }

  /** Put an up-to-date listing (e.g. from a cart or seller response) into the cache. */
  remember(...products: Product[]): void {
    if (!products.length) return;
    this.fetched.update((m) => {
      const next = new Map(m);
      for (const p of products) next.set(p.id, p);
      return next;
    });
  }

  // ── Server-side search ──────────────────────────────────────

  /** Shop page: filtered, sorted, faceted and paginated by the API. */
  async search(q: ProductQuery & { page?: number; limit?: number }): Promise<ServerQueryResult> {
    const res = await this.api.page<ProductDto, { total: number; page: number; totalPages: number; scopeTotal: number; facets: Facets }>('/products', {
      dept: q.dept,
      category: q.category,
      sub: q.sub,
      collection: q.collection,
      sellerId: q.sellerId,
      q: q.q?.trim() || undefined,
      categories: q.categories,
      departments: q.departments,
      sizes: q.sizes,
      colors: q.colors,
      brands: q.brands,
      conditions: q.conditions,
      minPrice: q.minPrice,
      maxPrice: q.maxPrice,
      inStock: q.inStock || undefined,
      onSale: q.onSale || undefined,
      sort: q.sort,
      page: q.page ?? 1,
      limit: q.limit ?? 24,
    });
    const items = res.data.map(toProduct);
    return { items, facets: res.meta.facets, scopeTotal: res.meta.scopeTotal, total: res.meta.total, page: res.meta.page, totalPages: res.meta.totalPages };
  }

  /** Header search-as-you-type, answered by the API. */
  async suggestRemote(term: string, limit = 6): Promise<Suggestions> {
    if (term.trim().length < 2) return { products: [], categories: [], brands: [] };
    const r = await this.api.get<{ products: ProductDto[]; categories: Suggestions['categories']; brands: string[] }>('/products/suggest', { q: term.trim(), limit });
    return { ...r, products: r.products.map(toProduct) };
  }

  async relatedRemote(id: string, limit = 12): Promise<Product[]> {
    return (await this.api.get<ProductDto[]>(`/products/${encodeURIComponent(id)}/related`, { limit })).map(toProduct);
  }

  // ── Availability ────────────────────────────────────────────

  totalStock(p: Product): number {
    return p.sizes.reduce((sum, s) => sum + s.stock, 0);
  }

  stockStatus(p: Product): StockStatus {
    const total = this.totalStock(p);
    return total === 0 ? 'sold-out' : total <= 2 ? 'low' : 'in-stock';
  }

  stockFor(p: Product, size: string): number {
    return p.sizes.find((s) => s.label === size)?.stock ?? 0;
  }

  discountPercent(p: Product): number {
    return p.originalPrice ? Math.round((1 - p.price / p.originalPrice) * 100) : 0;
  }

  // ── Querying ────────────────────────────────────────────────

  query(q: ProductQuery): QueryResult {
    const now = Date.now();
    const { items: scoped, scores } = this.scope(q, now);

    const apply = (except?: FacetKey) => scoped.filter((p) => this.passes(p, q, except));
    const items = this.sort(apply(), q.sort ?? (q.q ? 'relevance' : this.defaultSort(q)), scores);

    return { items, facets: this.facets(q, apply), scopeTotal: scoped.length };
  }

  /** Instant local suggestions from the snapshot (used while the API answer is on its way). */
  suggest(term: string, limit = 6): Suggestions {
    const q = term.trim().toLowerCase();
    if (q.length < 2) return { products: [], categories: [], brands: [] };
    const products = this.query({ q, sort: 'relevance' }).items.slice(0, limit);

    const seen = new Set<string>();
    const categories: { label: string; dept: Department; slug: string; sub?: string }[] = [];
    for (const p of this.products()) {
      for (const sub of p.subcategories) {
        const def = subcategoryDef(sub);
        const key = `${p.department}/${p.category}/${sub}`;
        if (def && !seen.has(key) && tokenMatches(def.label.toLowerCase(), q)) {
          seen.add(key);
          categories.push({ label: def.label, dept: p.department, slug: p.category, sub });
        }
      }
      const label = categoryLabel(p.category, p.department);
      const key = `${p.department}/${p.category}`;
      if (!seen.has(key) && (tokenMatches(label.toLowerCase(), q) || tokenMatches(p.type, q))) {
        seen.add(key);
        categories.push({ label, dept: p.department, slug: p.category });
      }
    }
    const brands = this.brands().filter((b) => b.toLowerCase().includes(q)).slice(0, 4);
    return { products, categories: categories.slice(0, 4), brands };
  }

  related(p: Product, limit = 8): Product[] {
    return this.products()
      .filter((o) => o.id !== p.id && this.stockStatus(o) !== 'sold-out')
      .map((o) => {
        let score = 0;
        if (o.category === p.category) score += 4;
        if (o.type === p.type) score += 2;
        if (o.department === p.department) score += 2;
        if (o.brand === p.brand) score += 1.5;
        if (o.era && p.era) score += 1;
        score += 1 - Math.min(1, Math.abs(o.price - p.price) / Math.max(p.price, 1));
        score += o.popularity / 200;
        return { o, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.o);
  }

  fromSeller(sellerId: string, excludeId?: string): Product[] {
    return this.sort(
      this.products().filter((p) => p.sellerId === sellerId && p.id !== excludeId),
      'featured',
    );
  }

  // ── Internals ───────────────────────────────────────────────

  private defaultSort(q: ProductQuery): SortKey {
    return collectionDef(q.collection)?.defaultSort ?? 'featured';
  }

  private scope(q: ProductQuery, now: number): { items: Product[]; scores: Map<string, number> } {
    const collection = collectionDef(q.collection);
    let items = this.products().filter(
      (p) =>
        (!q.dept || p.department === q.dept) &&
        (!q.category || p.category === q.category) &&
        (!q.sub || p.subcategories.includes(q.sub)) &&
        (!q.sellerId || p.sellerId === q.sellerId) &&
        (!collection || collection.match(p, now)),
    );

    const scores = new Map<string, number>();
    const term = q.q?.trim().toLowerCase();
    if (term) {
      const tokens = term.split(/\s+/).filter(Boolean);
      const depts = new Set(tokens.map((t) => DEPT_WORDS[t]).filter(Boolean));
      const words = tokens.filter((t) => !DEPT_WORDS[t]);
      items = items.filter((p) => {
        if (depts.size && !depts.has(p.department) && p.department !== 'unisex') return false;
        const score = this.score(p, words);
        if (score === null) return false;
        scores.set(p.id, score);
        return true;
      });
    }
    return { items, scores };
  }

  /** Every word must match somewhere; title and brand matches rank higher. Returns null on no match. */
  private score(p: Product, words: string[]): number | null {
    const fields: [string, number][] = [
      [p.title.toLowerCase(), 4],
      [p.brand.toLowerCase(), 4],
      [categoryLabel(p.category, p.department).toLowerCase(), 3],
      [p.type.toLowerCase(), 3],
      [p.subcategories.map((sub) => subcategoryDef(sub)?.label ?? sub).join(' ').toLowerCase(), 3],
      [p.tags.join(' ').toLowerCase(), 2],
      [p.colors.map((c) => c.name).join(' ').toLowerCase(), 2],
      [(p.era ? `${p.era} vintage` : '').toLowerCase(), 2],
      [p.material.toLowerCase(), 1],
      [p.specs.map((x) => x.value).join(' ').toLowerCase(), 1],
      [p.description.toLowerCase(), 0.5],
    ];
    let total = 0;
    for (const w of words) {
      let best = 0;
      for (const [text, weight] of fields) best = Math.max(best, weight * matchQuality(text, w));
      if (!best) return null;
      total += best;
    }
    return total;
  }

  private passes(p: Product, q: ProductQuery, except?: FacetKey): boolean {
    if (except !== 'categories' && q.categories?.length && !q.categories.includes(p.category)) return false;
    if (except !== 'departments' && q.departments?.length && !q.departments.includes(p.department)) return false;
    if (except !== 'brands' && q.brands?.length && !q.brands.includes(p.brand)) return false;
    if (except !== 'conditions' && q.conditions?.length && !q.conditions.includes(p.condition)) return false;
    if (except !== 'colors' && q.colors?.length && !p.colors.some((c) => q.colors!.includes(c.name))) return false;
    if (except !== 'sizes' && q.sizes?.length && !p.sizes.some((s) => s.stock > 0 && q.sizes!.includes(s.label))) return false;
    if (except !== 'price') {
      if (q.minPrice != null && p.price < q.minPrice) return false;
      if (q.maxPrice != null && p.price > q.maxPrice) return false;
    }
    if (q.inStock && this.totalStock(p) === 0) return false;
    if (q.onSale && !p.originalPrice) return false;
    return true;
  }

  private facets(q: ProductQuery, apply: (except?: FacetKey) => Product[]): Facets {
    const count = <T extends string>(list: Product[], pick: (p: Product) => T[]) => {
      const m = new Map<T, number>();
      for (const p of list) for (const v of new Set(pick(p))) m.set(v, (m.get(v) ?? 0) + 1);
      return m;
    };

    const cats = count(apply('categories'), (p) => [p.category]);
    const depts = count(apply('departments'), (p) => [p.department]);
    const sizes = count(apply('sizes'), (p) => p.sizes.filter((s) => s.stock > 0).map((s) => s.label));
    const brands = count(apply('brands'), (p) => [p.brand]);
    const conds = count(apply('conditions'), (p) => [p.condition]);
    const colorList = apply('colors');
    const colors = count(colorList, (p) => p.colors.map((c) => c.name));
    const hexes = new Map(colorList.flatMap((p) => p.colors.map((c) => [c.name, c.hex] as const)));
    const prices = apply('price').map((p) => p.price);

    // Keep selected values visible even if their count drops to zero.
    const withSelected = <T extends string>(m: Map<T, number>, selected?: T[]) => {
      selected?.forEach((s) => m.has(s) || m.set(s, 0));
      return m;
    };

    return {
      categories: [...withSelected(cats, q.categories)]
        .map(([value, n]) => ({ value, label: categoryLabel(value, q.dept), count: n }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      departments: [...withSelected(depts, q.departments)].map(([value, n]) => ({ value, label: DEPT_LABELS[value], count: n })),
      sizes: [...withSelected(sizes, q.sizes)]
        .map(([value, n]) => ({ value, label: value, count: n }))
        .sort((a, b) => sizeRank(a.value) - sizeRank(b.value) || a.value.localeCompare(b.value, undefined, { numeric: true })),
      colors: [...withSelected(colors, q.colors)]
        .map(([value, n]) => ({ value, label: value, count: n, hex: hexes.get(value) ?? '#999' }))
        .sort((a, b) => b.count - a.count),
      brands: [...withSelected(brands, q.brands)]
        .map(([value, n]) => ({ value, label: value, count: n }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      conditions: CONDITIONS.filter((c) => conds.has(c.slug) || q.conditions?.includes(c.slug)).map((c) => ({
        value: c.slug,
        label: c.label,
        count: conds.get(c.slug) ?? 0,
      })),
      priceRange: { min: prices.length ? Math.min(...prices) : 0, max: prices.length ? Math.max(...prices) : 0 },
    };
  }

  private sort(list: Product[], sort: SortKey, scores?: Map<string, number>): Product[] {
    const featured = (p: Product) => {
      const ageDays = (Date.now() - p.listedAt.getTime()) / 86_400_000;
      return p.popularity + Math.max(0, 20 - ageDays) + p.rating * 2;
    };
    const cmp: Record<SortKey, (a: Product, b: Product) => number> = {
      featured: (a, b) => featured(b) - featured(a),
      relevance: (a, b) => (scores?.get(b.id) ?? 0) - (scores?.get(a.id) ?? 0) || featured(b) - featured(a),
      newest: (a, b) => b.listedAt.getTime() - a.listedAt.getTime(),
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      popular: (a, b) => b.popularity - a.popularity,
      rating: (a, b) => b.rating - a.rating || b.reviewCount - a.reviewCount,
      discount: (a, b) => this.discountPercent(b) - this.discountPercent(a),
    };
    // Sold-out items stay visible (thrift is one-of-a-kind) but sink to the bottom.
    return [...list].sort((a, b) => {
      const soldA = this.totalStock(a) === 0 ? 1 : 0;
      const soldB = this.totalStock(b) === 0 ? 1 : 0;
      return soldA - soldB || cmp[sort](a, b);
    });
  }
}
