import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SmartImg } from '../../components/smart-img/smart-img';
import { LOOKS } from '../../data/looks';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService } from '../../services/product.service';

@Component({
  selector: 'app-looks',
  imports: [RouterLink, SmartImg, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page pt-10">
      <p class="eyebrow">Style collections</p>
      <h1 class="heading-display mt-1 text-5xl sm:text-6xl">Shop the look</h1>
      <p class="mt-2 max-w-2xl text-neutral-600">Complete outfits put together by our stylists from live listings. Every piece is available to buy individually.</p>
      <div class="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        @for (l of looks; track l.slug) {
          <a [routerLink]="['/looks', l.slug]" class="group">
            <div class="relative overflow-hidden rounded-3xl">
              <app-smart-img [src]="l.image" [alt]="l.title" class="aspect-[4/5]" imgClass="transition duration-700 group-hover:scale-105" />
              <span class="absolute top-4 left-4 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold">{{ available(l.productIds) }} pieces</span>
            </div>
            <h2 class="heading-display mt-4 text-3xl group-hover:underline">{{ l.title }}</h2>
            <p class="text-sm text-neutral-600">{{ l.subtitle }} · from {{ total(l.productIds) | money }}</p>
          </a>
        }
      </div>
    </section>
  `,
})
export class Looks {
  private readonly productsSvc = inject(ProductService);
  protected readonly looks = LOOKS;

  protected available(ids: string[]): number {
    return this.productsSvc.findMany(ids).length;
  }

  protected total(ids: string[]): number {
    return this.productsSvc.findMany(ids).reduce((s, p) => s + p.price, 0);
  }
}
