import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { authInterceptor } from '../app/core/api';
import type { User } from '../app/services/auth.service';
import type { ProductDto } from '../app/services/product.service';
import type { Seller } from '../app/models/product';

/** HttpClient with the real auth interceptor, backed by Angular's testing backend. */
export const provideApiTesting = () => [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting()];

export const SHIPPING = [
  { id: 'standard', label: 'Standard delivery', detail: 'Nationwide via courier', price: 35, days: [2, 4], freeOver: 500, regions: [] },
  { id: 'express', label: 'Express delivery', detail: 'Greater Accra & Kumasi only', price: 60, days: [1, 1], regions: ['Greater Accra', 'Ashanti'] },
];

export function product(over: Partial<ProductDto> = {}): ProductDto {
  const id = over.id ?? `item-${Math.random().toString(36).slice(2, 8)}`;
  return {
    id, title: 'Test Hoodie', brand: 'Champion', department: 'men', category: 'hoodies-sweatshirts', type: 'hoodie', description: 'A test listing.',
    price: 100, condition: 'like-new', conditionNote: '', sizeSystem: 'alpha', sizes: [{ label: 'M', stock: 2 }], colors: [{ name: 'Grey', hex: '#999' }],
    images: [{ url: '/x.jpg', card: '/x.jpg', thumb: '/x.jpg', alt: 'x' }], sellerId: 'test-shop', material: 'Cotton', tags: [], subcategories: [], specs: [],
    optionLabel: 'Size', listedAt: new Date().toISOString(), popularity: 85, flashDeal: false, rating: 4.5, reviewCount: 2, status: 'active', totalStock: 2,
    ...over,
  };
}

export const seller = (over: Partial<Seller> = {}): Seller => ({
  id: 'test-shop', name: 'Test Shop', owner: 'Kofi', avatar: '', banner: '', location: 'Accra', bio: '', specialty: 'Testing', rating: 4.8, sales: 10, joined: 2024, responseTime: 'within 1 hour', verified: true, ...over,
});

export function user(over: Partial<User> = {}): User {
  return {
    id: 'u1', email: 'ama@test.local', name: 'Demo Buyer', phone: '', role: 'buyer', emailVerified: true, createdAt: new Date().toISOString(), addresses: [],
    notifications: { messages: true, orderUpdates: true, priceDrops: true, promotions: false, email: true, sms: false },
    preferences: { hideSoldOut: false, preferredDepartment: 'all' },
    ...over,
  };
}

/**
 * Answers the requests every app instance makes on start: session restore,
 * catalogue snapshot, shop directory and delivery options.
 */
export function flushStartup(http: HttpTestingController, opts: { user?: User | null; products?: ProductDto[]; sellers?: Seller[] } = {}): void {
  for (const r of http.match((req) => req.url === '/api/v1/auth/refresh')) {
    if (opts.user) r.flush({ data: { user: opts.user, accessToken: 'mock-token', expiresIn: 900 } });
    else r.flush({ error: { status: 401, code: 'REFRESH_INVALID', message: 'Please sign in.' } }, { status: 401, statusText: 'Unauthorized' });
  }
  for (const r of http.match('/api/v1/products/catalog')) r.flush({ data: opts.products ?? [] });
  for (const r of http.match('/api/v1/sellers')) r.flush({ data: opts.sellers ?? [seller()] });
  for (const r of http.match('/api/v1/shipping/methods')) r.flush({ data: SHIPPING });
}

/** Let promise chains settle after flushing responses. */
export const settle = () => new Promise((r) => setTimeout(r, 0));
