import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Router, RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { Pagination } from '../../components/pagination/pagination';
import { ProductCard } from '../../components/product-card/product-card';
import { ProductRail } from '../../components/product-rail/product-rail';
import { SmartImg } from '../../components/smart-img/smart-img';
import { photoUrl } from '../../data/images';
import { categoryLabel, collectionDef, CONDITIONS, departmentDef, departmentTitle, SORT_OPTIONS, SortKey, subcategoryDef } from '../../data/taxonomy';
import { AuthService } from '../../services/auth.service';
import { Condition, Department } from '../../models/product';
import { Facets, ProductService, ServerQueryResult } from '../../services/product.service';
import { FilterPanel, FilterState } from './filter-panel';

const PAGE_SIZE = 24;
const EMPTY_FACETS: Facets = { categories: [], departments: [], sizes: [], colors: [], brands: [], conditions: [], priceRange: { min: 0, max: 0 } };
const list = (v?: string) => (v ? v.split(',').filter(Boolean) : []);
const num = (v?: string) => (v && !isNaN(Number(v)) ? Number(v) : undefined);

interface Crumb {
  label: string;
  link?: unknown[];
}

@Component({
  selector: 'app-shop',
  imports: [RouterLink, ProductCard, ProductRail, FilterPanel, Pagination, Icon, SmartImg],
  templateUrl: './shop.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shop {
  // Route params
  readonly dept = input<string>();
  readonly category = input<string>();
  readonly sub = input<string>();
  readonly collection = input<string>();
  // Query params
  readonly q = input<string>();
  readonly sort = input<string>();
  readonly page = input<string>();
  readonly cat = input<string>();
  readonly gender = input<string>();
  readonly size = input<string>();
  readonly color = input<string>();
  readonly brand = input<string>();
  readonly cond = input<string>();
  readonly min = input<string>();
  readonly max = input<string>();
  readonly instock = input<string>();
  readonly sale = input<string>();

  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly auth = inject(AuthService);
  protected readonly productsSvc = inject(ProductService);
  private readonly resultsTop = viewChild<ElementRef<HTMLElement>>('resultsTop');

  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly filtersOpen = signal(false);

  protected readonly deptDef = computed(() => departmentDef(this.dept()));
  protected readonly collectionDef = computed(() => collectionDef(this.collection()));
  protected readonly categoryDef = computed(() => this.deptDef()?.categories.find((c) => c.slug === this.category()));
  protected readonly subDef = computed(() => (this.sub() ? subcategoryDef(this.sub()) : undefined));

  /** Unknown department, category or collection in the URL. */
  protected readonly notFound = computed(() => {
    if (this.dept() && !this.deptDef()) return true;
    if (this.collection() && !this.collectionDef()) return true;
    if (this.sub() && this.subDef()?.category !== this.category()) return true;
    if (this.category() && !this.productsSvc.getAll().some((p) => p.category === this.category() && p.department === this.dept())) {
      return !this.deptDef()?.categories.some((c) => c.slug === this.category());
    }
    return false;
  });

  protected readonly filters = computed<FilterState>(() => ({
    categories: list(this.cat()),
    departments: list(this.gender()),
    sizes: list(this.size()),
    colors: list(this.color()),
    brands: list(this.brand()),
    conditions: list(this.cond()),
    min: num(this.min()),
    max: num(this.max()),
    // Shoppers can hide sold-out items by default in their preferences; ?instock=0 overrides it.
    inStock: this.instock() === '1' || (this.instock() !== '0' && !!this.auth.user()?.preferences.hideSoldOut),
    onSale: this.sale() === '1',
  }));

  protected readonly currentSort = computed<SortKey | undefined>(() => {
    const s = this.sort() as SortKey | undefined;
    return s && (SORT_OPTIONS.some((o) => o.value === s) || s === 'relevance') ? s : undefined;
  });

  /** Everything that determines the result page; changing any of it refetches from the API. */
  private readonly request = computed(() => {
    const f = this.filters();
    return {
      dept: this.deptDef()?.slug,
      category: this.category(),
      sub: this.sub(),
      collection: this.collection(),
      q: this.q(),
      categories: f.categories,
      departments: f.departments as Department[],
      sizes: f.sizes,
      colors: f.colors,
      brands: f.brands,
      conditions: f.conditions as Condition[],
      minPrice: f.min,
      maxPrice: f.max,
      inStock: f.inStock,
      onSale: f.onSale,
      sort: this.currentSort(),
      page: Math.max(1, num(this.page()) ?? 1),
      limit: PAGE_SIZE,
    };
  });

  /** Search, filters, facets and pagination are computed by the API across the whole catalogue. */
  protected readonly result = signal<ServerQueryResult>({ items: [], facets: EMPTY_FACETS, scopeTotal: 0, total: 0, page: 1, totalPages: 1 });
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  private requestSeq = 0;

  protected readonly total = computed(() => this.result().total);
  protected readonly totalPages = computed(() => this.result().totalPages);
  protected readonly currentPage = computed(() => this.result().page);
  protected readonly pageItems = computed(() => this.result().items);
  protected readonly rangeLabel = computed(() => {
    if (!this.total()) return '0 items';
    const start = (this.currentPage() - 1) * PAGE_SIZE + 1;
    const end = Math.min(this.total(), start + PAGE_SIZE - 1);
    return this.totalPages() > 1 ? `${start}–${end} of ${this.total()} items` : `${this.total()} ${this.total() === 1 ? 'item' : 'items'}`;
  });

  protected readonly heading = computed(() => {
    const d = this.deptDef();
    const c = this.collectionDef();
    if (c) return c.label;
    if (this.subDef()) return this.subDef()!.label;
    if (d && this.category()) {
      const label = categoryLabel(this.category()!, d.slug);
      return d.slug === 'tech' ? label : d.slug === 'unisex' ? `Unisex ${label}` : `${d.label}'s ${label}`;
    }
    if (d) return departmentTitle(d);
    if (this.q()) return `Results for “${this.q()}”`;
    return 'Shop all';
  });

  protected readonly description = computed(() => {
    const c = this.collectionDef();
    if (c) return c.description;
    const d = this.deptDef();
    if (d && !this.category()) return d.tagline;
    if (this.q()) return null;
    return d ? null : 'Every pre-loved piece on Taweh, from every seller.';
  });

  protected readonly crumbs = computed<Crumb[]>(() => {
    const out: Crumb[] = [{ label: 'Home', link: ['/'] }];
    const d = this.deptDef();
    if (this.collectionDef()) out.push({ label: this.collectionDef()!.label });
    else if (d) {
      out.push(this.category() ? { label: d.label, link: ['/shop', d.slug] } : { label: d.label });
      if (this.category()) out.push(this.sub() ? { label: categoryLabel(this.category()!, d.slug), link: ['/shop', d.slug, this.category()] } : { label: categoryLabel(this.category()!, d.slug) });
      if (this.subDef()) out.push({ label: this.subDef()!.label });
    } else out.push({ label: this.q() ? 'Search' : 'Shop' });
    return out;
  });

  protected readonly bannerImage = computed(() => {
    const c = this.collectionDef();
    return c ? photoUrl(c.photo, { w: 1600, h: 560, q: 75 }) : null;
  });

  protected readonly deptCategories = computed(() =>
    (this.deptDef()?.categories ?? []).map((c) => ({ ...c, image: photoUrl(c.photo, { w: 160, h: 160 }) })),
  );

  protected readonly activeChips = computed(() => {
    const f = this.filters();
    const chips: { label: string; patch: Partial<FilterState> }[] = [];
    const add = (key: 'categories' | 'departments' | 'sizes' | 'colors' | 'brands' | 'conditions', label: (v: string) => string) =>
      f[key].forEach((v) => chips.push({ label: label(v), patch: { [key]: f[key].filter((x) => x !== v) } }));
    add('departments', (v) => departmentDef(v)?.label ?? v);
    add('categories', (v) => categoryLabel(v, this.deptDef()?.slug));
    add('sizes', (v) => `Size ${v}`);
    add('colors', (v) => v);
    add('brands', (v) => v);
    add('conditions', (v) => CONDITIONS.find((c) => c.slug === v)?.label ?? v);
    if (f.min != null || f.max != null) {
      const label = f.min != null && f.max != null ? `GH₵${f.min} – GH₵${f.max}` : f.min != null ? `Over GH₵${f.min}` : `Under GH₵${f.max}`;
      chips.push({ label, patch: { min: undefined, max: undefined } });
    }
    if (f.inStock && this.instock() === '1') chips.push({ label: 'In stock', patch: { inStock: false } });
    if (f.onSale) chips.push({ label: 'On sale', patch: { onSale: false } });
    return chips;
  });

  protected readonly fallback = computed(() =>
    this.productsSvc.query({ sort: 'popular', inStock: true }).items.slice(0, 10),
  );

  constructor() {
    effect(() => {
      const req = this.request();
      if (this.notFound()) return;
      const seq = ++this.requestSeq;
      untracked(() => {
        this.loading.set(true);
        this.productsSvc
          .search(req)
          .then((r) => {
            if (seq !== this.requestSeq) return; // a newer request superseded this one
            this.result.set(r);
            this.loadError.set('');
            // Asked for a page past the end (e.g. after filtering): go to the last real page.
            if (r.page > r.totalPages && r.total > 0) this.goToPage(r.totalPages);
          })
          .catch((err: unknown) => seq === this.requestSeq && this.loadError.set((err as Error).message ?? 'Could not load products.'))
          .finally(() => seq === this.requestSeq && this.loading.set(false));
      });
    });
    effect(() => this.title.setTitle(`${this.notFound() ? 'Page not found' : this.heading().replace(/[“”]/g, '"')} | Taweh Shops`));
  }

  protected updateFilters(patch: Partial<FilterState>): void {
    const next = { ...this.filters(), ...patch };
    const join = (v: string[]) => (v.length ? v.join(',') : null);
    this.router.navigate([], {
      queryParams: {
        cat: join(next.categories),
        gender: join(next.departments),
        size: join(next.sizes),
        color: join(next.colors),
        brand: join(next.brands),
        cond: join(next.conditions),
        min: next.min ?? null,
        max: next.max ?? null,
        // Explicit 0 lets a shopper who hides sold-out items by default see them again.
        instock: next.inStock ? 1 : this.auth.user()?.preferences.hideSoldOut ? 0 : null,
        sale: next.onSale ? 1 : null,
        page: null,
      },
      queryParamsHandling: 'merge',
    });
  }

  protected clearFilters(): void {
    this.updateFilters({ categories: [], departments: [], sizes: [], colors: [], brands: [], conditions: [], min: undefined, max: undefined, inStock: false, onSale: false });
  }

  protected setSort(sort: string): void {
    this.router.navigate([], { queryParams: { sort: sort || null, page: null }, queryParamsHandling: 'merge' });
  }

  protected goToPage(page: number): void {
    this.router.navigate([], { queryParams: { page: page > 1 ? page : null }, queryParamsHandling: 'merge' });
    this.resultsTop()?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}
