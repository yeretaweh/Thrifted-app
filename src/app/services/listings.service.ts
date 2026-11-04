import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Api, ApiError, dataUrlToBlob } from '../core/api';
import { Condition, Department, Product, SizeSystem } from '../models/product';
import { AuthService, Result } from './auth.service';
import { ProductDto, ProductService, toProduct } from './product.service';

/** What Seller Hub's listing form submits. Photos are browser-compressed data URLs, uploaded first. */
export interface NewListing {
  title: string;
  brand: string;
  model?: string;
  department: Department;
  category: string;
  subcategories: string[];
  description: string;
  material: string;
  price: number;
  originalPrice?: number;
  condition: Condition;
  conditionNote: string;
  sizeSystem: SizeSystem;
  optionLabel: string;
  sizes: { label: string; stock: number }[];
  colors: string[];
  images: string[];
  specs: { label: string; value: string }[];
  warranty?: string;
}

export type SellerListing = Product & { paused: boolean };

/**
 * A seller's own listings (including paused ones) and every write to them.
 * Ownership is enforced by the API; these calls simply fail for anyone else.
 */
@Injectable({ providedIn: 'root' })
export class ListingsService {
  private readonly api = inject(Api);
  private readonly auth = inject(AuthService);
  private readonly products = inject(ProductService);
  private readonly list = signal<SellerListing[]>([]);
  readonly loaded = signal(false);

  readonly mine = computed(() => (this.auth.role() === 'seller' ? this.list() : []));

  constructor() {
    effect(() => {
      const isSeller = this.auth.role() === 'seller';
      untracked(() => {
        this.list.set([]);
        this.loaded.set(false);
        if (isSeller) void this.reload();
      });
    });
  }

  async reload(): Promise<void> {
    try {
      const page = await this.api.page<ProductDto & { paused: boolean }>('/sellers/me/products', { limit: 500 });
      this.list.set(page.data.map((p) => ({ ...toProduct(p), paused: p.paused })));
    } finally {
      this.loaded.set(true);
    }
  }

  async update(product: Product, patch: { price: number; originalPrice: number | null; stock: Record<string, number>; paused: boolean }): Promise<Result> {
    if (!(patch.price > 0)) return { ok: false, error: 'Enter a valid price.' };
    if (patch.originalPrice != null && patch.originalPrice <= patch.price) return { ok: false, error: 'The "was" price must be higher than the current price.' };
    return this.write(() =>
      this.api.patch<ProductDto>(`/products/${product.id}`, { price: patch.price, originalPrice: patch.originalPrice, stock: patch.stock, status: patch.paused ? 'paused' : 'active' }),
    );
  }

  setPaused(product: Product, paused: boolean): Promise<Result> {
    return this.write(() => this.api.post<ProductDto>(`/products/${product.id}/status`, { status: paused ? 'paused' : 'active' }));
  }

  async create(input: NewListing): Promise<Result & { id?: string }> {
    if (this.auth.role() !== 'seller') return { ok: false, error: 'Only seller accounts can create listings.' };
    try {
      const form = new FormData();
      input.images.forEach((src, i) => form.append('files', dataUrlToBlob(src), `photo-${i + 1}.jpg`));
      const uploaded = await this.api.post<{ storageKey: string }[]>('/uploads/product-images', form);
      const { images: _images, ...rest } = input;
      const created = await this.api.post<ProductDto>('/products', {
        ...rest,
        model: rest.model || undefined,
        warranty: rest.warranty || undefined,
        originalPrice: rest.originalPrice || undefined,
        images: uploaded.map((u) => ({ storageKey: u.storageKey })),
      });
      await this.afterWrite(created);
      return { ok: true, id: created.id };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  /** Never-ordered listings are deleted; ones with order history are archived (the API decides). */
  async remove(product: Product): Promise<Result & { archived?: boolean }> {
    try {
      const r = await this.api.delete<{ deleted: boolean; archived: boolean }>(`/products/${product.id}`);
      this.list.update((l) => l.filter((p) => p.id !== product.id));
      await this.products.reload();
      return { ok: true, archived: r.archived };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  private async write(call: () => Promise<ProductDto>): Promise<Result> {
    try {
      await this.afterWrite(await call());
      return { ok: true };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }

  private async afterWrite(p: ProductDto): Promise<void> {
    const product = toProduct(p);
    this.products.remember(product);
    this.list.update((l) => {
      const row = { ...product, paused: product.status === 'paused' };
      return l.some((x) => x.id === p.id) ? l.map((x) => (x.id === p.id ? row : x)) : [row, ...l];
    });
    void this.products.reload();
  }
}
