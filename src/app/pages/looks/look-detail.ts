import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { ProductCard } from '../../components/product-card/product-card';
import { SmartImg } from '../../components/smart-img/smart-img';
import { LOOKS, lookBySlug } from '../../data/looks';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';

@Component({
  selector: 'app-look-detail',
  imports: [RouterLink, ProductCard, SmartImg, Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (look(); as l) {
      <section class="container-page pt-6">
        <nav class="text-xs text-neutral-500"><a routerLink="/looks" class="hover:text-ink">Style looks</a><span class="mx-1.5">/</span><span class="text-ink">{{ l.title }}</span></nav>
        <div class="mt-5 grid gap-10 lg:grid-cols-12">
          <div class="lg:col-span-5">
            <div class="lg:sticky lg:top-36">
              <app-smart-img [src]="l.image" [alt]="l.title" [eager]="true" class="aspect-[4/5] rounded-3xl" />
            </div>
          </div>
          <div class="lg:col-span-7">
            <p class="eyebrow">Style collection</p>
            <h1 class="heading-display mt-1 text-5xl sm:text-6xl">{{ l.title }}</h1>
            <p class="mt-2 text-lg text-neutral-700">{{ l.subtitle }}</p>
            <p class="mt-4 max-w-xl leading-relaxed text-neutral-600">{{ l.description }}</p>
            <div class="mt-6 flex flex-wrap items-center gap-4 rounded-2xl bg-paper p-5">
              <div class="flex-1">
                <p class="text-sm text-neutral-600">Complete the look</p>
                <p class="text-2xl font-bold">{{ total() | money }}</p>
                @if (savings() > 0) {
                  <p class="text-sm text-sale">Save {{ savings() | money }} vs original prices</p>
                }
              </div>
              <p class="max-w-xs text-xs text-neutral-500">Choose your size for each piece with <strong>Quick view</strong> — every item is sold individually.</p>
            </div>
            <div class="mt-8 grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3">
              @for (p of products(); track p.id) {
                <app-product-card [product]="p" />
              }
            </div>
          </div>
        </div>
      </section>
      <section class="container-page mt-20">
        <h2 class="heading-display text-3xl">More looks</h2>
        <div class="mt-6 grid gap-5 sm:grid-cols-3">
          @for (o of others(); track o.slug) {
            <a [routerLink]="['/looks', o.slug]" class="group on-media relative overflow-hidden rounded-2xl">
              <app-smart-img [src]="o.image" [alt]="o.title" class="aspect-[3/2]" imgClass="transition duration-700 group-hover:scale-105" />
              <div class="absolute inset-0 flex items-end bg-gradient-to-t from-black/70 to-transparent p-5">
                <span class="heading-display text-2xl text-white">{{ o.title }} <app-icon name="arrow-right" class="inline size-5" /></span>
              </div>
            </a>
          }
        </div>
      </section>
    } @else {
      <section class="container-page py-24 text-center">
        <h1 class="heading-display text-4xl">Look not found</h1>
        <a routerLink="/looks" class="btn-primary mt-6">Browse all looks</a>
      </section>
    }
  `,
})
export class LookDetail {
  readonly slug = input.required<string>();
  private readonly productsSvc = inject(ProductService);
  private readonly title = inject(Title);

  protected readonly look = computed(() => lookBySlug(this.slug()));
  protected readonly products = computed(() => this.productsSvc.findMany(this.look()?.productIds ?? []));
  protected readonly total = computed(() => this.products().reduce((s, p) => s + p.price, 0));
  protected readonly savings = computed(() => this.products().reduce((s, p) => s + ((p.originalPrice ?? p.price) - p.price), 0));
  protected readonly others = computed(() => LOOKS.filter((l) => l.slug !== this.slug()).slice(0, 3));

  constructor() {
    effect(() => this.title.setTitle(`${this.look()?.title ?? 'Look'} | Taweh Shops`));
  }
}
