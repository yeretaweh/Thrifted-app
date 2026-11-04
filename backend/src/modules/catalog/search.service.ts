import { Injectable } from '@nestjs/common';
import { Department, Prisma } from '@prisma/client';
import { fromApi, SortKey, toApi } from '../../common/enums';
import { toMinor, fromMinor } from '../../common/money';
import { Page } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { CategoriesService } from './categories.service';
import { SearchProductsDto } from './dto/search.dto';
import { productInclude, toProductDto } from './product.mapper';
import { BAG_TYPES, COLLECTION_DEFAULT_SORT, DEPT_WORDS, sizeRank } from './taxonomy';

type FacetKey = 'categories' | 'departments' | 'sizes' | 'colors' | 'brands' | 'conditions' | 'price';
const sql = Prisma.sql;
const AND = (parts: Prisma.Sql[]) => (parts.length ? Prisma.join(parts, ' AND ') : sql`TRUE`);
const FROM = sql`FROM "Product" p JOIN "Category" c ON c.id = p."categoryId"`;

/** Escape LIKE wildcards so user input is matched literally. */
const likeEscape = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Plural-tolerant pattern: "dresses" also matches "dress", "sneakers" matches "sneaker". */
function patterns(word: string): [string, string] {
  const exact = `%${likeEscape(word)}%`;
  if (word.length > 4 && word.endsWith('es')) return [exact, `%${likeEscape(word.slice(0, -2))}%`];
  if (word.length > 3 && word.endsWith('s')) return [exact, `%${likeEscape(word.slice(0, -1))}%`];
  return [exact, exact];
}

/**
 * Catalogue search, filtering, sorting, faceting and pagination in SQL.
 * Every user value is passed as a bound parameter (Prisma.sql), never
 * concatenated into the query text.
 *
 * Facets follow the usual storefront rule: each facet's counts apply every
 * active filter except its own, so choosing "Nike" still shows other brands.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly categories: CategoriesService,
  ) {}

  async search(q: SearchProductsDto) {
    const words = this.words(q.q);
    const scope = this.scope(q, words);
    const refine = this.refinements(q);
    const where = (except?: FacetKey) => AND([...scope, ...Object.entries(refine).filter(([k]) => k !== except).flatMap(([, v]) => v)]);
    const score = this.scoreExpr(words.terms);
    const sort: SortKey = q.sort ?? (words.terms.length ? 'relevance' : ((q.collection && COLLECTION_DEFAULT_SORT[q.collection]) as SortKey) || 'featured');
    const offset = (q.page - 1) * q.limit;

    const [rows, [{ total }], [{ scopeTotal }], facets] = await Promise.all([
      this.prisma.$queryRaw<{ id: string }[]>(sql`SELECT p.id ${FROM} WHERE ${where()} ORDER BY (p."totalStock" = 0) ASC, ${this.orderBy(sort, score)}, p.id ASC LIMIT ${q.limit} OFFSET ${offset}`),
      this.prisma.$queryRaw<{ total: number }[]>(sql`SELECT COUNT(*)::int AS total ${FROM} WHERE ${where()}`),
      this.prisma.$queryRaw<{ scopeTotal: number }[]>(sql`SELECT COUNT(*)::int AS "scopeTotal" ${FROM} WHERE ${AND(scope)}`),
      q.facets === false ? Promise.resolve(undefined) : this.facets(q, where),
    ]);

    const products = await this.prisma.product.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: productInclude });
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = rows.map((r) => byId.get(r.id)).filter((p) => !!p).map((p) => toProductDto(p!));
    return new Page(items, total, q.page, q.limit, { scopeTotal, sort, ...(facets ? { facets } : {}) });
  }

  /** Header search-as-you-type: products, matching categories and brands. */
  async suggest(term: string, limit: number) {
    const q = term.trim().toLowerCase();
    if (q.length < 2) return { products: [], categories: [], brands: [] };
    const pattern = `%${likeEscape(q)}%`;
    const page = await this.search(Object.assign(new SearchProductsDto(), { q, sort: 'relevance', limit, page: 1, facets: false }));
    const cats = await this.prisma.$queryRaw<{ slug: string; name: string; department: Department; parentSlug: string | null }[]>(sql`
      SELECT c.slug, c.name, c.department, parent.slug AS "parentSlug"
      FROM "Category" c LEFT JOIN "Category" parent ON parent.id = c."parentId"
      WHERE c.active AND lower(c.name) LIKE ${pattern}
        AND EXISTS (
          SELECT 1 FROM "Product" p
          WHERE p.status = 'active' AND (p."categoryId" = c.id OR EXISTS (SELECT 1 FROM "ProductSubcategory" ps WHERE ps."productId" = p.id AND ps."categoryId" = c.id))
        )
      ORDER BY c."parentId" NULLS FIRST, c."sortOrder" LIMIT 4`);
    const brands = await this.prisma.$queryRaw<{ brand: string }[]>(sql`
      SELECT DISTINCT p.brand FROM "Product" p WHERE p.status = 'active' AND lower(p.brand) LIKE ${pattern} ORDER BY p.brand LIMIT 4`);
    return {
      products: page.items,
      categories: cats.map((c) => (c.parentSlug ? { label: c.name, dept: c.department, slug: c.parentSlug, sub: c.slug } : { label: c.name, dept: c.department, slug: c.slug })),
      brands: brands.map((b) => b.brand),
    };
  }

  /** Similar in-stock items: same category/type/department/brand, similar price, then popularity. */
  async related(productId: string, limit: number) {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>(sql`
      WITH base AS (SELECT * FROM "Product" WHERE id = ${productId})
      SELECT o.id FROM "Product" o, base b
      WHERE o.id <> b.id AND o.status = 'active' AND o."totalStock" > 0 AND ${this.liveSeller('o')}
      ORDER BY (
        (CASE WHEN o."categoryId" = b."categoryId" THEN 4 ELSE 0 END) +
        (CASE WHEN o.type = b.type THEN 2 ELSE 0 END) +
        (CASE WHEN o.department = b.department THEN 2 ELSE 0 END) +
        (CASE WHEN o.brand = b.brand THEN 1.5 ELSE 0 END) +
        (CASE WHEN o.era IS NOT NULL AND b.era IS NOT NULL THEN 1 ELSE 0 END) +
        (1 - LEAST(1, ABS(o."priceMinor" - b."priceMinor")::float / GREATEST(b."priceMinor", 1))) +
        o.popularity / 200.0
      ) DESC, o.id
      LIMIT ${limit}`);
    const products = await this.prisma.product.findMany({ where: { id: { in: rows.map((r) => r.id) } }, include: productInclude });
    const byId = new Map(products.map((p) => [p.id, p]));
    return rows.map((r) => byId.get(r.id)).filter((p) => !!p).map((p) => toProductDto(p!));
  }

  // ── Query building ─────────────────────────────────────────

  private words(text?: string): { terms: string[]; depts: Department[] } {
    const tokens = (text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);
    const depts = [...new Set(tokens.map((t) => DEPT_WORDS[t]).filter(Boolean))] as Department[];
    return { terms: tokens.filter((t) => !DEPT_WORDS[t]), depts };
  }

  private liveSeller(alias: string): Prisma.Sql {
    return sql`EXISTS (SELECT 1 FROM "SellerProfile" sp JOIN "User" u ON u.id = sp."userId" WHERE sp.id = ${Prisma.raw(`${alias}."sellerId"`)} AND u.status = 'active')`;
  }

  /** Where the shopper is browsing. */
  private scope(q: SearchProductsDto, words: { terms: string[]; depts: Department[] }): Prisma.Sql[] {
    const parts: Prisma.Sql[] = [sql`p.status = 'active'`, this.liveSeller('p')];
    if (q.dept) parts.push(sql`p.department = ${q.dept}::"Department"`);
    if (q.category) parts.push(sql`c.slug = ${q.category}`);
    if (q.sub) parts.push(sql`EXISTS (SELECT 1 FROM "ProductSubcategory" ps JOIN "Category" sc ON sc.id = ps."categoryId" WHERE ps."productId" = p.id AND sc.slug = ${q.sub})`);
    if (q.sellerId) parts.push(sql`p."sellerId" = ${q.sellerId}`);
    if (q.collection) parts.push(this.collection(q.collection));
    // "mens hoodie" keeps unisex items: they're for everyone.
    if (words.depts.length) parts.push(sql`(p.department = ANY(${words.depts}::"Department"[]) OR p.department = 'unisex')`);
    for (const w of words.terms) {
      const [exact, stem] = patterns(w);
      parts.push(sql`(p."searchText" LIKE ${exact} OR p."searchText" LIKE ${stem})`);
    }
    return parts;
  }

  private collection(slug: string): Prisma.Sql {
    switch (slug) {
      case 'new-arrivals': return sql`p."listedAt" >= now() - interval '14 days'`;
      case 'trending': return sql`p.popularity >= 80`;
      case 'deals': return sql`p."compareAtMinor" IS NOT NULL`;
      case 'flash-deals': return sql`p."flashDeal"`;
      case 'vintage': return sql`p.era IS NOT NULL`;
      case 'bags-backpacks': return sql`p.type = ANY(${BAG_TYPES})`;
      case 'watches': return sql`p.type = 'watch'`;
      case 'jewelry': return sql`p.type = 'jewelry'`;
      case 'gaming':
        return sql`(EXISTS (SELECT 1 FROM "ProductSubcategory" ps JOIN "Category" sc ON sc.id = ps."categoryId" WHERE ps."productId" = p.id AND sc.slug IN ('gaming-consoles', 'gaming-accessories')) OR 'gaming' = ANY(p.tags))`;
      case 'shoes': return sql`c.slug = 'shoes'`;
      default: return sql`FALSE`;
    }
  }

  /** What the shopper filtered on, keyed by facet so a facet can ignore its own filter. */
  private refinements(q: SearchProductsDto): Record<FacetKey | 'other', Prisma.Sql[]> {
    const r: Record<FacetKey | 'other', Prisma.Sql[]> = { categories: [], departments: [], sizes: [], colors: [], brands: [], conditions: [], price: [], other: [] };
    if (q.categories?.length) r.categories.push(sql`c.slug = ANY(${q.categories})`);
    if (q.departments?.length) r.departments.push(sql`p.department = ANY(${q.departments}::"Department"[])`);
    if (q.brands?.length) r.brands.push(sql`p.brand = ANY(${q.brands})`);
    if (q.conditions?.length) r.conditions.push(sql`p.condition = ANY(${q.conditions.map((c) => fromApi(c))}::"Condition"[])`);
    if (q.colors?.length) r.colors.push(sql`EXISTS (SELECT 1 FROM "ProductColor" pc WHERE pc."productId" = p.id AND pc.name = ANY(${q.colors}))`);
    if (q.sizes?.length) r.sizes.push(sql`EXISTS (SELECT 1 FROM "ProductVariant" v WHERE v."productId" = p.id AND v.stock > 0 AND v.label = ANY(${q.sizes}))`);
    if (q.minPrice != null) r.price.push(sql`p."priceMinor" >= ${toMinor(q.minPrice)}`);
    if (q.maxPrice != null) r.price.push(sql`p."priceMinor" <= ${toMinor(q.maxPrice)}`);
    if (q.inStock) r.other.push(sql`p."totalStock" > 0`);
    if (q.onSale) r.other.push(sql`p."compareAtMinor" IS NOT NULL`);
    for (const s of q.spec ?? []) {
      const i = s.indexOf(':');
      r.other.push(sql`EXISTS (SELECT 1 FROM "ProductSpec" x WHERE x."productId" = p.id AND x.key = ${s.slice(0, i)} AND lower(x.value) LIKE ${`%${likeEscape(s.slice(i + 1).toLowerCase())}%`})`);
    }
    return r;
  }

  /** Relevance: per word, the best-weighted field it matches (title/brand 4, category/type 3, tags 2, anything else 1). */
  private scoreExpr(terms: string[]): Prisma.Sql {
    if (!terms.length) return sql`0`;
    const perWord = terms.map((w) => {
      const [exact, stem] = patterns(w);
      const field = (expr: Prisma.Sql, weight: number) => sql`CASE WHEN ${expr} LIKE ${exact} THEN ${weight}::float WHEN ${expr} LIKE ${stem} THEN ${weight * 0.6}::float ELSE 0 END`;
      return sql`GREATEST(${field(sql`lower(p.title)`, 4)}, ${field(sql`lower(p.brand)`, 4)}, ${field(sql`lower(c.name)`, 3)}, ${field(sql`lower(p.type)`, 3)}, ${field(sql`lower(array_to_string(p.tags, ' '))`, 2)}, ${field(sql`p."searchText"`, 1)})`;
    });
    return sql`(${Prisma.join(perWord, ' + ')})`;
  }

  private orderBy(sort: SortKey, score: Prisma.Sql): Prisma.Sql {
    const featured = sql`(p.popularity + GREATEST(0, 20 - EXTRACT(EPOCH FROM (now() - p."listedAt")) / 86400) + p."ratingAvg" * 2)`;
    switch (sort) {
      case 'relevance': return sql`${score} DESC, ${featured} DESC`;
      case 'newest': return sql`p."listedAt" DESC`;
      case 'price-asc': return sql`p."priceMinor" ASC`;
      case 'price-desc': return sql`p."priceMinor" DESC`;
      case 'popular': return sql`p.popularity DESC`;
      case 'rating': return sql`p."ratingAvg" DESC, p."ratingCount" DESC`;
      case 'discount': return sql`(CASE WHEN p."compareAtMinor" IS NULL THEN 0 ELSE 1 - p."priceMinor"::float / p."compareAtMinor" END) DESC`;
      default: return sql`${featured} DESC`;
    }
  }

  private async facets(q: SearchProductsDto, where: (except?: FacetKey) => Prisma.Sql) {
    type Row = { value: string; count: number };
    const [cats, depts, sizes, colors, brands, conds, [price]] = await Promise.all([
      this.prisma.$queryRaw<Row[]>(sql`SELECT c.slug AS value, COUNT(*)::int AS count ${FROM} WHERE ${where('categories')} GROUP BY c.slug`),
      this.prisma.$queryRaw<Row[]>(sql`SELECT p.department::text AS value, COUNT(*)::int AS count ${FROM} WHERE ${where('departments')} GROUP BY p.department`),
      this.prisma.$queryRaw<Row[]>(sql`SELECT v.label AS value, COUNT(DISTINCT p.id)::int AS count ${FROM} JOIN "ProductVariant" v ON v."productId" = p.id AND v.stock > 0 WHERE ${where('sizes')} GROUP BY v.label`),
      this.prisma.$queryRaw<(Row & { hex: string })[]>(sql`SELECT pc.name AS value, MIN(pc.hex) AS hex, COUNT(DISTINCT p.id)::int AS count ${FROM} JOIN "ProductColor" pc ON pc."productId" = p.id WHERE ${where('colors')} GROUP BY pc.name`),
      this.prisma.$queryRaw<Row[]>(sql`SELECT p.brand AS value, COUNT(*)::int AS count ${FROM} WHERE ${where('brands')} GROUP BY p.brand`),
      this.prisma.$queryRaw<Row[]>(sql`SELECT p.condition::text AS value, COUNT(*)::int AS count ${FROM} WHERE ${where('conditions')} GROUP BY p.condition`),
      this.prisma.$queryRaw<{ min: number | null; max: number | null }[]>(sql`SELECT MIN(p."priceMinor")::int AS min, MAX(p."priceMinor")::int AS max ${FROM} WHERE ${where('price')}`),
    ]);

    // Keep selected values visible even when their count drops to zero.
    const withSelected = <T extends Row>(rows: T[], selected: string[] | undefined, extra: Partial<T> = {}) => {
      const out = [...rows];
      for (const s of selected ?? []) if (!out.some((r) => r.value === s)) out.push({ value: s, count: 0, ...extra } as T);
      return out;
    };
    const labels = await this.categories.labels();
    const deptLabel: Record<string, string> = { men: 'Men', women: 'Women', unisex: 'Unisex', tech: 'Tech & Electronics' };
    const condOrder = ['brand_new', 'like_new', 'excellent', 'good', 'fair'];
    const condLabel: Record<string, string> = { brand_new: 'Brand New', like_new: 'Like New', excellent: 'Excellent', good: 'Good', fair: 'Fair' };
    const selectedConds = q.conditions?.map((c) => fromApi(c));

    return {
      categories: withSelected(cats, q.categories)
        .map((r) => ({ value: r.value, label: labels(r.value, q.dept), count: r.count }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      departments: withSelected(depts, q.departments).map((r) => ({ value: r.value, label: deptLabel[r.value] ?? r.value, count: r.count })),
      sizes: withSelected(sizes, q.sizes)
        .map((r) => ({ value: r.value, label: r.value, count: r.count }))
        .sort((a, b) => sizeRank(a.value) - sizeRank(b.value) || a.value.localeCompare(b.value, undefined, { numeric: true })),
      colors: withSelected(colors, q.colors, { hex: '#999' })
        .map((r) => ({ value: r.value, label: r.value, count: r.count, hex: r.hex }))
        .sort((a, b) => b.count - a.count),
      brands: withSelected(brands, q.brands)
        .map((r) => ({ value: r.value, label: r.value, count: r.count }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
      conditions: withSelected(conds, selectedConds)
        .sort((a, b) => condOrder.indexOf(a.value) - condOrder.indexOf(b.value))
        .map((r) => ({ value: toApi(r.value), label: condLabel[r.value], count: r.count })),
      priceRange: { min: fromMinor(price?.min ?? 0), max: fromMinor(price?.max ?? 0) },
    };
  }
}
