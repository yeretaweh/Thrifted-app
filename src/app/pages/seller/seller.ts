import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { ContactSeller } from '../../components/account/contact-seller';
import { Avatar } from '../../components/avatar/avatar';
import { Icon } from '../../components/icon/icon';
import { ProductCard } from '../../components/product-card/product-card';
import { RatingStars } from '../../components/rating-stars/rating-stars';
import { SmartImg } from '../../components/smart-img/smart-img';
import { SellersService } from '../../services/sellers.service';
import { categoryLabel, SORT_OPTIONS, SortKey } from '../../data/taxonomy';
import { DatePipe } from '@angular/common';
import { ProductService } from '../../services/product.service';
import { ReviewsService } from '../../services/reviews.service';

@Component({
  selector: 'app-seller-profile',
  imports: [RouterLink, ProductCard, SmartImg, Icon, RatingStars, DatePipe, Avatar, ContactSeller],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './seller.html',
})
export class SellerProfile {
  readonly id = input.required<string>();
  private readonly productsSvc = inject(ProductService);
  private readonly reviewsSvc = inject(ReviewsService);
  private readonly title = inject(Title);

  protected readonly sortOptions = SORT_OPTIONS;
  private readonly sellersSvc = inject(SellersService);
  protected readonly seller = computed(() => this.sellersSvc.byId(this.id()));
  protected readonly sort = linkedSignal<string, SortKey>({ source: this.id, computation: () => 'featured' });
  protected readonly category = linkedSignal<string, string | null>({ source: this.id, computation: () => null });

  private readonly all = computed(() => this.productsSvc.query({ sellerId: this.id(), sort: this.sort() }));
  protected readonly categories = computed(() =>
    this.all().facets.categories.map((c) => ({ ...c, label: categoryLabel(c.value) })),
  );
  protected readonly products = computed(() => {
    const cat = this.category();
    return cat ? this.all().items.filter((p) => p.category === cat) : this.all().items;
  });
  protected readonly activeCount = computed(() => this.all().items.filter((p) => this.productsSvc.totalStock(p) > 0).length);
  protected readonly recentReviews = computed(() =>
    this.all()
      .items.flatMap((p) => this.reviewsSvc.reviewsFor(p).map((r) => ({ ...r, product: p })))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 6),
  );
  protected readonly reviewCount = computed(() => this.all().items.reduce((s, p) => s + p.reviewCount, 0));

  constructor() {
    effect(() => this.title.setTitle(`${this.seller()?.name ?? 'Seller not found'} | Taweh Shops`));
  }
}
