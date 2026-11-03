import { Injectable } from '@angular/core';
import { Product, Review } from '../models/product';
import { seedReviews } from '../data/reviews-seed';
import { persistedSignal } from './storage';

type StoredReview = Omit<Review, 'createdAt'> & { createdAt: string };

export interface RatingSummary {
  average: number;
  count: number;
  /** Count of reviews per star, index 0 = 1 star. */
  distribution: [number, number, number, number, number];
}

export interface NewReview {
  author: string;
  rating: number;
  title: string;
  body: string;
  size?: string;
  /** True when the reviewer has an order containing this product. */
  verified?: boolean;
}

@Injectable({ providedIn: 'root' })
export class ReviewsService {
  private readonly submitted = persistedSignal<StoredReview[]>('reviews', []);
  private readonly seeded = new Map<string, Review[]>();

  /** All reviews for a product, newest first. Reads a signal, so it is reactive. */
  reviewsFor(product: Product): Review[] {
    const mine = this.submitted()
      .filter((r) => r.productId === product.id)
      .map((r) => ({ ...r, createdAt: new Date(r.createdAt) }));
    return [...mine, ...this.seedFor(product)].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  summary(product: Product): RatingSummary {
    const reviews = this.reviewsFor(product);
    const distribution: RatingSummary['distribution'] = [0, 0, 0, 0, 0];
    let total = 0;
    for (const r of reviews) {
      distribution[r.rating - 1]++;
      total += r.rating;
    }
    return {
      average: reviews.length ? Math.round((total / reviews.length) * 10) / 10 : 0,
      count: reviews.length,
      distribution,
    };
  }

  add(productId: string, review: NewReview): void {
    const stored: StoredReview = {
      id: crypto.randomUUID(),
      productId,
      author: review.author.trim(),
      rating: Math.min(5, Math.max(1, Math.round(review.rating))),
      title: review.title.trim(),
      body: review.body.trim(),
      size: review.size || undefined,
      createdAt: new Date().toISOString(),
      verified: !!review.verified,
    };
    this.submitted.update((list) => [stored, ...list]);
  }

  private seedFor(product: Product): Review[] {
    let seeded = this.seeded.get(product.id);
    if (!seeded) {
      seeded = seedReviews(product);
      this.seeded.set(product.id, seeded);
    }
    return seeded;
  }
}
