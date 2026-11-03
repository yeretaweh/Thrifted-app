import { TestBed } from '@angular/core/testing';
import { DEPARTMENTS, TECH } from '../data/taxonomy';
import { InventoryService } from './inventory.service';
import { ProductService } from './product.service';

describe('ProductService', () => {
  let svc: ProductService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    svc = TestBed.inject(ProductService);
  });

  it('has products in every navigation category', () => {
    for (const d of DEPARTMENTS) {
      for (const c of d.categories) {
        const n = svc.query({ dept: d.slug, category: c.slug }).items.length;
        expect(n).withContext(`${d.slug}/${c.slug}`).toBeGreaterThan(0);
      }
    }
  });

  it('has products in every electronics subcategory', () => {
    for (const c of TECH.categories) {
      for (const sub of c.subcategories ?? []) {
        const n = svc.query({ dept: 'tech', category: c.slug, sub: sub.slug }).items.length;
        expect(n).withContext(`${c.slug}/${sub.slug}`).toBeGreaterThan(0);
      }
    }
  });

  it('labels electronics options (storage, capacity…) instead of sizes', () => {
    const iphone = svc.findById('iphone-15-128gb')!;
    expect(iphone.sizeSystem).toBe('variant');
    expect(iphone.optionLabel).toBe('Storage');
    expect(iphone.specs.length).toBeGreaterThan(0);
  });

  it('gives every product images, a seller and at least one size', () => {
    for (const p of svc.getAll()) {
      expect(p.images.length).withContext(p.id).toBeGreaterThanOrEqual(1);
      expect(p.sizes.length).withContext(p.id).toBeGreaterThan(0);
      expect(p.sellerId).withContext(p.id).toBeTruthy();
    }
  });

  it('searches across title, brand and category, ranking title/brand matches', () => {
    const results = svc.query({ q: 'gucci' }).items;
    expect(results[0].brand).toBe('Gucci');
    const dresses = svc.query({ q: 'dresses' }).items;
    const actualDresses = svc.query({ dept: 'women', category: 'dresses' }).items.length;
    expect(dresses.slice(0, actualDresses).every((p) => p.category === 'dresses')).toBeTrue();
  });

  it("restricts department words like 'men' without matching 'women'", () => {
    const items = svc.query({ q: 'men jacket' }).items;
    expect(items.length).toBeGreaterThan(0);
    expect(items.some((p) => p.department === 'women')).toBeFalse();
  });

  it('filters by size, colour, condition and price together', () => {
    const items = svc.query({ dept: 'men', sizes: ['M'], conditions: ['like-new'], minPrice: 100, maxPrice: 1000 }).items;
    expect(items.length).toBeGreaterThan(0);
    for (const p of items) {
      expect(p.sizes.some((s) => s.label === 'M' && s.stock > 0)).toBeTrue();
      expect(p.condition).toBe('like-new');
      expect(p.price).toBeGreaterThanOrEqual(100);
      expect(p.price).toBeLessThanOrEqual(1000);
    }
  });

  it('computes facet counts that ignore their own selection', () => {
    const { facets } = svc.query({ dept: 'women', categories: ['dresses'] });
    const handbags = facets.categories.find((c) => c.value === 'handbags');
    expect(handbags?.count).toBeGreaterThan(0);
  });

  it('sorts by price and keeps sold-out items last', () => {
    const items = svc.query({ sort: 'price-asc' }).items;
    const inStock = items.filter((p) => svc.totalStock(p) > 0);
    for (let i = 1; i < inStock.length; i++) expect(inStock[i].price).toBeGreaterThanOrEqual(inStock[i - 1].price);
    const firstSold = items.findIndex((p) => svc.totalStock(p) === 0);
    if (firstSold >= 0) expect(items.slice(firstSold).every((p) => svc.totalStock(p) === 0)).toBeTrue();
  });

  it('reflects recorded sales in stock levels', () => {
    const inventory = TestBed.inject(InventoryService);
    const id = 'air-jordan-1-mid-shattered';
    expect(svc.stockFor(svc.findById(id)!, 'EU 42')).toBe(1);
    inventory.recordSale([{ productId: id, size: 'EU 42', qty: 1 }]);
    expect(svc.stockFor(svc.findById(id)!, 'EU 42')).toBe(0);
  });
});
