import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Countdown } from '../../components/countdown/countdown';
import { Icon } from '../../components/icon/icon';
import { ProductCard } from '../../components/product-card/product-card';
import { ProductRail } from '../../components/product-rail/product-rail';
import { SectionHeader } from '../../components/section-header/section-header';
import { SmartImg } from '../../components/smart-img/smart-img';
import { PhotoKey, photoUrl } from '../../data/images';
import { LOOKS } from '../../data/looks';
import { SellersService } from '../../services/sellers.service';
import { DEPARTMENTS, TECH } from '../../data/taxonomy';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';
import { RecentlyViewedService } from '../../services/recently-viewed.service';
import { RecommendationService } from '../../services/recommendation.service';

interface Slide {
  eyebrow: string;
  title: string;
  text: string;
  image: string;
  primary: { label: string; link: string };
  secondary?: { label: string; link: string };
}

const img = (key: PhotoKey, w: number, h: number) => photoUrl(key, { w, h, q: 75 });

@Component({
  selector: 'app-home',
  imports: [RouterLink, ProductCard, ProductRail, SectionHeader, SmartImg, Countdown, Icon, MoneyPipe],
  templateUrl: './home.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {
  private readonly productsSvc = inject(ProductService);
  private readonly reco = inject(RecommendationService);
  private readonly recent = inject(RecentlyViewedService);

  protected readonly slides: Slide[] = [
    {
      eyebrow: 'The Thrift Edit · New season',
      title: 'Pre-loved fashion, hand-picked for you',
      text: 'Thousands of quality-checked pieces from trusted sellers across Ghana — at up to 70% below retail.',
      image: img('thriftStore', 1800, 900),
      primary: { label: 'Shop Women', link: '/shop/women' },
      secondary: { label: 'Shop Men', link: '/shop/men' },
    },
    {
      eyebrow: 'Sneaker season',
      title: 'Grails, legit-checked',
      text: 'Jordans, Air Force 1s and more — authenticated and deep-cleaned by Sole Revival.',
      image: img('jordanFeet', 1800, 900),
      primary: { label: 'Shop sneakers', link: '/collections/shoes' },
      secondary: { label: 'Flash deals', link: '/collections/flash-deals' },
    },
    {
      eyebrow: 'New · Tech & Electronics',
      title: 'Phones, laptops & more — tested and guaranteed',
      text: 'Pre-owned iPhones, MacBooks, consoles and home appliances from verified tech sellers, with seller warranty included.',
      image: img('gadgetsFlatlay', 1800, 900),
      primary: { label: 'Shop tech', link: '/shop/tech' },
      secondary: { label: 'Gaming', link: '/collections/gaming' },
    },
    {
      eyebrow: 'Vintage collection',
      title: 'Real vintage. Real character.',
      text: 'Shearling truckers, 90s denim and single-stitch tees from the decades that did it best.',
      image: img('shearlingRack', 1800, 900),
      primary: { label: 'Explore vintage', link: '/collections/vintage' },
    },
  ];
  protected readonly slide = signal(0);
  private paused = false;

  protected readonly techGroups = TECH.categories.map((c) => ({
    ...c,
    image: photoUrl(c.photo, { w: 600, h: 600 }),
    picks: (c.subcategories ?? []).slice(0, 4),
  }));
  protected readonly techPicks = computed(() => this.productsSvc.query({ dept: 'tech', sort: 'popular', inStock: true }).items.slice(0, 12));
  protected readonly techBanner = img('laptopTeam', 1600, 700);

  protected readonly departments = DEPARTMENTS.filter((d) => d.slug === 'women' || d.slug === 'men').map((d) => ({
    ...d,
    image: img(d.slug === 'women' ? 'womanSunnies' : 'streetMan', 900, 1100),
    picks: d.categories.slice(0, 6).map((c) => ({ ...c, image: photoUrl(c.photo, { w: 300, h: 380 }) })),
  }));

  protected readonly popularCategories = [
    { label: 'Dresses', link: ['/shop', 'women', 'dresses'], image: img('dressRedFloral', 500, 640) },
    { label: 'Sneakers', link: ['/collections', 'shoes'], image: img('af1Pastel', 500, 640) },
    { label: 'Jackets & Coats', link: ['/shop', 'men', 'jackets-coats'], image: img('leatherJacketMan', 500, 640) },
    { label: 'Handbags', link: ['/shop', 'women', 'handbags'], image: img('gucciMarmont', 500, 640) },
    { label: 'Denim', link: ['/shop'], params: { q: 'jeans' }, image: img('levisStack', 500, 640) },
    { label: 'Suits', link: ['/shop', 'men', 'suits-formal'], image: img('suitBlueMan', 500, 640) },
    { label: 'Watches', link: ['/collections', 'watches'], image: img('diverWatch', 500, 640) },
    { label: 'Jewelry', link: ['/collections', 'jewelry'], image: img('necklacesLayered', 500, 640) },
  ];

  protected readonly flashDeals = computed(() => this.productsSvc.query({ collection: 'flash-deals', inStock: true }).items);
  protected readonly trending = computed(() => this.productsSvc.query({ collection: 'trending', inStock: true }).items.slice(0, 12));
  protected readonly newArrivals = computed(() => this.productsSvc.query({ collection: 'new-arrivals', inStock: true }).items.slice(0, 12));
  protected readonly sneakers = computed(() =>
    this.productsSvc.query({ collection: 'shoes', sort: 'popular', inStock: true }).items.filter((p) => p.type === 'sneakers').slice(0, 8),
  );
  protected readonly deals = computed(() => this.productsSvc.query({ collection: 'deals', sort: 'discount', inStock: true }).items.slice(0, 8));
  protected readonly recommended = computed(() => this.reco.recommend(12));
  protected readonly recentlyViewed = computed(() => this.recent.products().slice(0, 12));
  protected readonly looks = LOOKS.slice(0, 3);
  private readonly sellersSvc = inject(SellersService);
  protected readonly topSellers = computed(() => [...this.sellersSvc.all()].filter((s) => s.sales > 0).sort((a, b) => b.rating * Math.log(b.sales) - a.rating * Math.log(a.sales)).slice(0, 4));
  protected readonly sneakerBanner = img('jordanRed', 900, 1100);
  protected readonly dealsBanner = img('shopperCoat', 1600, 700);
  protected readonly sellBanner = img('rackWhite', 1400, 700);

  constructor() {
    const id = setInterval(() => !this.paused && this.next(), 6500);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }

  protected next(): void {
    this.slide.update((i) => (i + 1) % this.slides.length);
  }

  protected prev(): void {
    this.slide.update((i) => (i - 1 + this.slides.length) % this.slides.length);
  }

  protected pause(paused: boolean): void {
    this.paused = paused;
  }

  protected lookTotal(ids: string[]): number {
    return this.productsSvc.findMany(ids).reduce((s, p) => s + p.price, 0);
  }

  protected lookCount(ids: string[]): number {
    return this.productsSvc.findMany(ids).length;
  }
}
