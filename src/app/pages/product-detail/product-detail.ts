import { ChangeDetectionStrategy, Component, computed, effect, inject, input, linkedSignal, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { ContactSeller } from '../../components/account/contact-seller';
import { Avatar } from '../../components/avatar/avatar';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { ProductRail } from '../../components/product-rail/product-rail';
import { RatingStars } from '../../components/rating-stars/rating-stars';
import { SmartImg } from '../../components/smart-img/smart-img';
import { AddToBag } from '../../components/variant-picker/add-to-bag';
import { SellersService } from '../../services/sellers.service';
import { categoryLabel, conditionDef, CONDITIONS, departmentDef, subcategoryDef } from '../../data/taxonomy';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { CartService } from '../../services/cart.service';
import { ReportsService } from '../../services/reports.service';
import { Product } from '../../models/product';
import { addBusinessDays, OrdersService } from '../../services/orders.service';
import { ProductService } from '../../services/product.service';
import { RecentlyViewedService } from '../../services/recently-viewed.service';
import { ReviewsService } from '../../services/reviews.service';
import { UiService } from '../../services/ui.service';

const REVIEWS_PAGE = 4;

interface ReviewDraft {
  rating: number;
  title: string;
  body: string;
  author: string;
  size: string;
}

@Component({
  selector: 'app-product-detail',
  imports: [RouterLink, FormsModule, DatePipe, MoneyPipe, SmartImg, Icon, RatingStars, ConditionBadge, AddToBag, ProductRail, Avatar, ContactSeller],
  templateUrl: './product-detail.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductDetail {
  readonly id = input.required<string>();

  private readonly productsSvc = inject(ProductService);
  private readonly reviewsSvc = inject(ReviewsService);
  private readonly recent = inject(RecentlyViewedService);
  private readonly orders = inject(OrdersService);
  private readonly auth = inject(AuthService);
  private readonly title = inject(Title);
  private readonly sellersSvc = inject(SellersService);
  protected readonly ui = inject(UiService);

  private readonly cart = inject(CartService);
  private readonly reports = inject(ReportsService);
  protected readonly conditions = CONDITIONS;
  protected readonly freeThreshold = this.cart.freeDeliveryThreshold;

  protected readonly product = computed(() => this.productsSvc.findById(this.id()));
  /** False until the API has answered for this id (avoids a "not available" flash for items outside the snapshot). */
  protected readonly loaded = signal(false);
  /** Whether the signed-in buyer bought this and hasn't reviewed it yet. */
  protected readonly eligibility = signal<{ canReview: boolean; reason?: string; size?: string }>({ canReview: false });
  protected readonly serverRelated = signal<Product[] | null>(null);
  protected readonly isOwnListing = computed(() => !!this.product() && this.auth.user()?.sellerId === this.product()!.sellerId);
  // Reporting
  protected readonly reporting = signal(false);
  protected readonly reportReason = signal('misleading-listing');
  protected readonly reportDetails = signal('');
  protected readonly reportReasons = [
    { id: 'misleading-listing', label: 'Misleading description or photos' },
    { id: 'counterfeit', label: 'Counterfeit or replica' },
    { id: 'prohibited-item', label: 'Prohibited item' },
    { id: 'fraud', label: 'Suspected scam' },
    { id: 'other', label: 'Something else' },
  ];
  protected readonly seller = computed(() => {
    const p = this.product();
    return p ? this.sellersSvc.byId(p.sellerId) : undefined;
  });
  protected readonly condition = computed(() => {
    const p = this.product();
    return p ? conditionDef(p.condition) : undefined;
  });
  protected readonly discount = computed(() => {
    const p = this.product();
    return p ? this.productsSvc.discountPercent(p) : 0;
  });
  protected readonly status = computed(() => {
    const p = this.product();
    return p ? this.productsSvc.stockStatus(p) : 'sold-out';
  });
  protected readonly totalStock = computed(() => {
    const p = this.product();
    return p ? this.productsSvc.totalStock(p) : 0;
  });

  protected readonly crumbs = computed(() => {
    const p = this.product();
    if (!p) return [];
    const d = departmentDef(p.department)!;
    const crumbs = [
      { label: 'Home', link: ['/'] },
      { label: d.label, link: ['/shop', d.slug] },
      { label: categoryLabel(p.category, p.department), link: ['/shop', d.slug, p.category] },
    ];
    const sub = subcategoryDef(p.subcategories[p.subcategories.length - 1]);
    if (sub) crumbs.push({ label: sub.label, link: ['/shop', d.slug, p.category, sub.slug] });
    return crumbs;
  });

  protected readonly specs = computed(() => {
    const p = this.product();
    if (!p) return [];
    return [
      ...p.specs,
      { label: 'Brand', value: p.brand },
      { label: 'Department', value: departmentDef(p.department)!.label },
      { label: 'Category', value: categoryLabel(p.category, p.department) },
      { label: 'Material', value: p.material },
      { label: 'Colour', value: p.colors.map((c) => c.name).join(', ') },
      ...(p.sizeSystem === 'one-size' ? [] : [{ label: `${p.optionLabel}s offered`, value: p.sizes.map((s) => s.label).join(', ') }]),
      ...(p.warranty ? [{ label: 'Warranty', value: p.warranty }] : []),
      ...(p.era ? [{ label: 'Era', value: `Vintage ${p.era}` }] : []),
      { label: 'Listed', value: p.listedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) },
      { label: 'Item ID', value: p.id.toUpperCase().slice(0, 18) },
    ];
  });

  // Gallery
  protected readonly imageIndex = linkedSignal({ source: this.id, computation: () => 0 });
  protected readonly zoom = signal<{ x: number; y: number } | null>(null);

  // Delivery
  protected readonly delivery = computed(() => {
    const now = new Date();
    const fmt = (d: Date) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    return this.cart.deliveryOptions().map((o) => ({
      ...o,
      eta: o.days[0] === o.days[1] ? fmt(addBusinessDays(now, o.days[0])) : `${fmt(addBusinessDays(now, o.days[0]))} – ${fmt(addBusinessDays(now, o.days[1]))}`,
    }));
  });

  // Reviews
  protected readonly reviews = computed(() => {
    const p = this.product();
    return p ? this.reviewsSvc.reviewsFor(p) : [];
  });
  protected readonly summary = computed(() => {
    const p = this.product();
    return p ? this.reviewsSvc.summary(p) : { average: 0, count: 0, distribution: [0, 0, 0, 0, 0] };
  });
  protected readonly reviewsShown = linkedSignal({ source: this.id, computation: () => REVIEWS_PAGE });
  protected readonly visibleReviews = computed(() => this.reviews().slice(0, this.reviewsShown()));
  protected readonly writing = signal(false);
  protected readonly draft = signal<ReviewDraft>({ rating: 0, title: '', body: '', author: '', size: '' });
  protected readonly draftErrors = signal<Record<string, string>>({});
  protected readonly hoverRating = signal(0);

  // Rails
  protected readonly related = computed(() => {
    const p = this.product();
    return this.serverRelated() ?? (p ? this.productsSvc.related(p, 12) : []);
  });
  protected readonly moreFromSeller = computed(() => {
    const p = this.product();
    return p ? this.productsSvc.fromSeller(p.sellerId, p.id).slice(0, 12) : [];
  });
  protected readonly recentlyViewed = computed(() => this.recent.products().filter((p) => p.id !== this.id()).slice(0, 12));

  protected readonly openSection = linkedSignal<string, string | null>({ source: this.id, computation: () => (this.productsSvc.findById(this.id())?.specs.length ? 'specs' : 'description') });

  constructor() {
    effect(() => {
      const p = this.product();
      untracked(() => {
        if (p) {
          this.recent.track(p.id);
          this.title.setTitle(`${p.brand} ${p.title} | Taweh Shops`);
        } else {
          this.title.setTitle('Item not found | Taweh Shops');
        }
        this.writing.set(false);
        this.draftErrors.set({});
        this.draft.set({ rating: 0, title: '', body: '', author: this.auth.user()?.name ?? '', size: '' });
      });
    });
    // Fresh stock, reviews and similar items from the API whenever the item changes.
    effect(() => {
      const id = this.id();
      const signedIn = this.auth.user()?.id;
      untracked(() => {
        this.loaded.set(false);
        this.serverRelated.set(null);
        this.productsSvc.load(id).catch(() => null).finally(() => this.loaded.set(true));
        void this.reviewsSvc.load(id);
        this.productsSvc.relatedRemote(id, 12).then((r) => this.serverRelated.set(r)).catch(() => undefined);
        if (signedIn) this.orders.reviewEligibility(id).then((e) => this.eligibility.set(e));
        else this.eligibility.set({ canReview: false, reason: 'Sign in with the account you ordered with to review this item.' });
      });
    });
  }

  protected onZoomMove(e: MouseEvent): void {
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    this.zoom.set({ x: ((e.clientX - rect.left) / rect.width) * 100, y: ((e.clientY - rect.top) / rect.height) * 100 });
  }

  protected step(delta: number): void {
    const n = this.product()?.images.length ?? 1;
    this.imageIndex.update((i) => (i + delta + n) % n);
  }

  protected onGalleryScroll(e: Event): void {
    const el = e.target as HTMLElement;
    this.imageIndex.set(Math.round(el.scrollLeft / el.clientWidth));
  }

  protected toggleSection(id: string): void {
    this.openSection.set(this.openSection() === id ? null : id);
  }

  protected percent(n: number): number {
    const total = this.summary().count;
    return total ? Math.round((n / total) * 100) : 0;
  }

  protected updateDraft(patch: Partial<ReviewDraft>): void {
    this.draft.update((d) => ({ ...d, ...patch }));
  }

  protected async submitReview(): Promise<void> {
    const p = this.product();
    if (!p) return;
    const d = this.draft();
    const errors: Record<string, string> = {};
    if (!d.rating) errors['rating'] = 'Please choose a star rating.';
    if (d.title.trim().length < 3) errors['title'] = 'Add a short headline (3+ characters).';
    if (d.body.trim().length < 10) errors['body'] = 'Tell other shoppers a little more (10+ characters).';
    this.draftErrors.set(errors);
    if (Object.keys(errors).length) return;

    const result = await this.reviewsSvc.add(p.id, { rating: d.rating, title: d.title.trim(), body: d.body.trim(), size: d.size || this.eligibility().size });
    if (!result.ok) {
      this.draftErrors.set({ body: result.error });
      return;
    }
    this.writing.set(false);
    this.eligibility.set({ canReview: false, reason: 'You have already reviewed this item.' });
    this.draft.set({ rating: 0, title: '', body: '', author: d.author, size: '' });
    void this.productsSvc.load(p.id);
    this.ui.toast('Thanks! Your review has been published.');
  }

  protected openReview(): void {
    if (this.writing()) return this.writing.set(false);
    if (!this.eligibility().canReview) {
      this.ui.toast(this.eligibility().reason ?? 'Only shoppers who bought this item can review it.', { tone: 'info' });
      return;
    }
    this.writing.set(true);
  }

  protected async submitReport(): Promise<void> {
    const p = this.product();
    if (!p) return;
    if (!this.auth.isLoggedIn()) {
      this.ui.toast('Sign in to report a listing.', { tone: 'info' });
      return;
    }
    const r = await this.reports.report({ targetType: 'product', targetId: p.id, reason: this.reportReason(), details: this.reportDetails().trim() });
    this.ui.toast(r.ok ? 'Thanks — our team will review this listing.' : r.error, { tone: r.ok ? 'success' : 'error' });
    if (r.ok) {
      this.reporting.set(false);
      this.reportDetails.set('');
    }
  }
}
