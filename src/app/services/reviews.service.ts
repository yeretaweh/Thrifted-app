import { inject, Injectable, signal } from '@angular/core';
import { Api, ApiError } from '../core/api';
import { Product, Review } from '../models/product';

type ReviewDto = Omit<Review, 'createdAt'> & { createdAt: string };

export interface RatingSummary {
  average: number;
  count: number;
  /** Count of reviews per star, index 0 = 1 star. */
  distribution: [number, number, number, number, number];
}

export interface NewReview {
  rating: number;
  title: string;
  body: string;
  size?: string;
}

const EMPTY: RatingSummary = { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] };

/** Product reviews from the API. Only buyers who purchased an item can review it. */
@Injectable({ providedIn: 'root' })
export class ReviewsService {
  private readonly api = inject(Api);
  private readonly cache = signal<Map<string, { reviews: Review[]; summary: RatingSummary }>>(new Map());

  /** Reviews for a product, newest first (call `load` first). Reactive. */
  reviewsFor(product: Product): Review[] {
    return this.cache().get(product.id)?.reviews ?? [];
  }

  /** Server summary once loaded; until then, the rating carried on the listing. */
  summary(product: Product): RatingSummary {
    return this.cache().get(product.id)?.summary ?? { ...EMPTY, average: product.rating, count: product.reviewCount };
  }

  async load(productId: string): Promise<void> {
    try {
      const page = await this.api.page<ReviewDto, { summary: RatingSummary }>(`/products/${encodeURIComponent(productId)}/reviews`, { limit: 50 });
      const reviews = page.data.map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
      this.cache.update((m) => new Map(m).set(productId, { reviews, summary: page.meta.summary }));
    } catch {
      // Reviews are non-essential; the page still works.
    }
  }

  async add(productId: string, review: NewReview): Promise<{ ok: true } | { ok: false; error: string }> {
    try {
      await this.api.post(`/products/${encodeURIComponent(productId)}/reviews`, { ...review, size: review.size || undefined });
      await this.load(productId);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: ApiError.from(err).message };
    }
  }
}
