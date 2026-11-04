import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { product, provideApiTesting } from '../../testing/api-testing';
import { ProductService } from './product.service';

describe('ProductService', () => {
  let http: HttpTestingController;
  let svc: ProductService;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: provideApiTesting() });
    http = TestBed.inject(HttpTestingController);
    svc = TestBed.inject(ProductService);
  });

  it('loads the live catalogue snapshot and converts dates', async () => {
    http.expectOne('/api/v1/products/catalog').flush({ data: [product({ id: 'a', listedAt: '2026-11-01T10:00:00Z' }), product({ id: 'paused', status: 'paused' })] });
    await svc.ready;
    expect(svc.findById('a')!.listedAt).toEqual(new Date('2026-11-01T10:00:00Z'));
    expect(svc.getAll().map((p) => p.id)).toEqual(['a']); // paused listings aren't public
  });

  it('still starts (and reports the problem) when the API is down', async () => {
    http.expectOne('/api/v1/products/catalog').error(new ProgressEvent('error'), { status: 0 });
    await svc.ready;
    expect(svc.getAll()).toEqual([]);
    expect(svc.loadError()).toContain('couldn’t reach');
  });

  it('sends Shop page queries to the API and returns its page, facets and totals', async () => {
    http.expectOne('/api/v1/products/catalog').flush({ data: [] });
    const pending = svc.search({ dept: 'women', category: 'dresses', brands: ['Zara', 'H&M'], minPrice: 50, inStock: true, sort: 'price-asc', page: 2, limit: 24 });
    const req = http.expectOne((r) => r.url === '/api/v1/products');
    expect(req.request.params.get('brands')).toBe('Zara,H&M');
    expect(req.request.params.get('dept')).toBe('women');
    expect(req.request.params.get('inStock')).toBe('true');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.has('onSale')).toBeFalse();
    req.flush({ data: [product({ id: 'd1' })], meta: { page: 2, limit: 24, total: 30, totalPages: 2, hasNext: false, scopeTotal: 40, facets: { categories: [], departments: [], sizes: [], colors: [], brands: [], conditions: [], priceRange: { min: 50, max: 300 } } } });
    const r = await pending;
    expect(r).toEqual(jasmine.objectContaining({ total: 30, page: 2, totalPages: 2, scopeTotal: 40 }));
    expect(r.items[0].listedAt instanceof Date).toBeTrue();
  });

  it('fresh single-item loads override the snapshot (current stock)', async () => {
    http.expectOne('/api/v1/products/catalog').flush({ data: [product({ id: 'x', sizes: [{ label: 'M', stock: 3 }] })] });
    await svc.ready;
    const pending = svc.load('x');
    http.expectOne('/api/v1/products/x').flush({ data: product({ id: 'x', sizes: [{ label: 'M', stock: 0 }] }) });
    await pending;
    expect(svc.totalStock(svc.findById('x')!)).toBe(0);
    expect(svc.stockStatus(svc.findById('x')!)).toBe('sold-out');
  });

  it('ranks related items locally from the snapshot', async () => {
    http.expectOne('/api/v1/products/catalog').flush({
      data: [product({ id: 'a', category: 'shoes', brand: 'Nike' }), product({ id: 'b', category: 'shoes', brand: 'Nike' }), product({ id: 'c', category: 'dresses', department: 'women' })],
    });
    await svc.ready;
    expect(svc.related(svc.findById('a')!, 2)[0].id).toBe('b');
  });
});
