import { ChangeDetectionStrategy, Component, computed, effect, inject, input } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { Icon } from '../../components/icon/icon';
import { SizeGuideContent } from '../../components/size-guide/size-guide';
import { CONDITIONS } from '../../data/taxonomy';
import { CartService } from '../../services/cart.service';
import { MoneyPipe } from '../../pipes/money.pipe';

interface Topic {
  slug: string;
  title: string;
  intro: string;
  sections: { heading: string; body: string }[];
}

const TOPICS: Topic[] = [
  {
    slug: 'delivery',
    title: 'Delivery information',
    intro: 'We deliver to all 16 regions of Ghana. Each seller ships within 1 business day of your order.',
    sections: [
      { heading: 'Tracking', body: 'You will receive a tracking link by SMS and email once your parcel is collected from the seller.' },
      { heading: 'Multiple sellers', body: 'If your order contains items from different sellers they may arrive in separate parcels. You only pay delivery once.' },
      { heading: 'Sundays & public holidays', body: 'Couriers do not deliver on Sundays or public holidays; delivery estimates skip these days automatically.' },
    ],
  },
  {
    slug: 'returns',
    title: 'Returns & refunds',
    intro: "If an item isn't as described, you can return it within 14 days of delivery for a full refund.",
    sections: [
      { heading: 'What qualifies', body: 'Items that are significantly different from the listing — wrong size, undisclosed damage, or not authentic. Change-of-mind returns are at the seller’s discretion.' },
      { heading: 'How to return', body: 'Contact us with your order number and photos. We will arrange a free courier collection and refund you within 3 business days of the seller receiving the item.' },
      { heading: 'Refund method', body: 'Refunds go back to your original payment method. Cash-on-delivery orders are refunded via Mobile Money.' },
    ],
  },
  {
    slug: 'faq',
    title: 'Frequently asked questions',
    intro: 'Quick answers to the questions we hear most.',
    sections: [
      { heading: 'Are the items clean?', body: 'Yes. Sellers must wash or dry-clean every item before dispatch. Shoes are deep-cleaned and deodorised.' },
      { heading: 'How do condition grades work?', body: CONDITIONS.map((c) => `${c.label}: ${c.description}`).join(' ') },
      { heading: 'Why is there only one of most items?', body: 'Thrift is one-of-a-kind by nature. When a single item sells it is marked sold out everywhere instantly.' },
      { heading: 'Can I reserve an item?', body: 'Items are not reserved in your bag — the first person to check out gets it. Save items to your wishlist to keep an eye on them.' },
      { heading: 'How do promo codes work?', body: 'Enter your code in the bag. One code per order. Some codes require a minimum spend, shown when you apply them.' },
    ],
  },
  {
    slug: 'sell',
    title: 'Sell with Taweh',
    intro: 'Join hundreds of independent sellers reaching shoppers across Ghana.',
    sections: [
      { heading: 'Who can sell', body: 'Individuals clearing their wardrobe, thrift market traders and vintage dealers. Every new seller is reviewed by our team.' },
      { heading: 'Fees', body: 'Listing is free. We take a 12% commission on each sale, which covers payment processing and buyer protection.' },
      { heading: 'Getting paid', body: 'Payouts are sent to your Mobile Money wallet 48 hours after the buyer receives their item.' },
    ],
  },
  {
    slug: 'authenticity',
    title: 'Authenticity promise',
    intro: 'Designer items listed by verified luxury sellers are checked before they reach you.',
    sections: [
      { heading: 'How we check', body: 'Verified sellers inspect stitching, hardware, serial codes and materials, and provide proof of purchase or a third-party certificate where available.' },
      { heading: 'If it isn’t authentic', body: 'You will receive a full refund including delivery, and the seller will be removed from the marketplace.' },
    ],
  },
  {
    slug: 'buyer-protection',
    title: 'Buyer protection',
    intro: 'Every purchase on Taweh is covered from checkout to delivery.',
    sections: [
      { heading: 'Covered', body: 'Items that never arrive, arrive damaged, or are significantly not as described.' },
      { heading: 'How to claim', body: 'Contact us within 14 days of the delivery date with your order number and photos.' },
    ],
  },
  {
    slug: 'terms',
    title: 'Terms of service',
    intro: 'These terms govern your use of the Taweh Shops marketplace.',
    sections: [
      { heading: 'Marketplace role', body: 'Taweh Shops connects independent sellers with buyers. Sellers are responsible for the accuracy of their listings.' },
      { heading: 'Orders', body: 'An order is a binding agreement to buy once placed. Prices are in Ghana cedis (GH₵) and include VAT where applicable.' },
      { heading: 'Accounts', body: 'You are responsible for keeping your login details secure. We may suspend accounts that misuse the platform.' },
    ],
  },
  {
    slug: 'privacy',
    title: 'Privacy policy',
    intro: 'We collect only what we need to process your orders and improve your shopping experience.',
    sections: [
      { heading: 'What we store', body: 'Your name, email, delivery address and order history. Browsing history (recently viewed items) stays on your device and is used for recommendations.' },
      { heading: 'Payment details', body: 'Card and Mobile Money details are entered on our payment provider’s secure page (Paystack) and never reach our servers. We keep only a masked summary, such as “Visa ••••4081”, for your order record.' },
      { heading: 'Your rights', body: 'You can request a copy or deletion of your data at any time by contacting us.' },
    ],
  },
  {
    slug: 'cookies',
    title: 'Cookie policy',
    intro: 'We use one essential cookie to keep you signed in, and local storage on your device for a few preferences.',
    sections: [
      { heading: 'Sign-in cookie', body: 'A secure, HttpOnly cookie keeps you signed in. Scripts on the page can’t read it, and it is only ever sent to our sign-in endpoint.' },
      { heading: 'Local storage', body: 'Recently viewed items, your theme, and — before you sign in — your bag and wishlist are stored on this device. Once you sign in, your bag and wishlist are saved to your account.' },
      { heading: 'Clearing data', body: 'Clearing your browser data signs you out and clears your guest bag. Anything saved to your account is kept.' },
    ],
  },
];

const ALL = [...TOPICS.map((t) => ({ slug: t.slug, title: t.title })), { slug: 'size-guide', title: 'Size guide' }, { slug: 'contact', title: 'Contact us' }];

@Component({
  selector: 'app-help',
  imports: [RouterLink, RouterLinkActive, Icon, SizeGuideContent, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="container-page pt-10">
      <p class="eyebrow">Help centre</p>
      <div class="mt-6 grid gap-10 lg:grid-cols-12">
        <nav class="lg:col-span-3" aria-label="Help topics">
          <ul class="scrollbar-none flex gap-2 overflow-x-auto lg:flex-col lg:gap-0.5">
            @for (t of all; track t.slug) {
              <li class="shrink-0">
                <a [routerLink]="['/help', t.slug]" routerLinkActive="bg-ink text-white hover:bg-ink" class="block rounded-full px-4 py-2 text-sm whitespace-nowrap transition hover:bg-neutral-100 lg:rounded-lg">{{ t.title }}</a>
              </li>
            }
          </ul>
        </nav>

        <article class="max-w-3xl lg:col-span-9">
          @switch (topic()) {
            @case ('size-guide') {
              <h1 class="heading-display text-5xl">Size guide</h1>
              <p class="mt-2 mb-8 text-neutral-600">Use the charts below, or enter a measurement to get a size recommendation.</p>
              <app-size-guide-content />
            }
            @case ('contact') {
              <h1 class="heading-display text-5xl">Contact us</h1>
              <p class="mt-2 text-neutral-600">Our customer care team is available Monday to Saturday, 9:00 – 18:00 GMT.</p>
              <div class="mt-8 grid gap-4 sm:grid-cols-3">
                <a href="mailto:info@example.com" class="rounded-2xl border border-neutral-200 p-5 transition hover:border-ink"><app-icon name="chat" class="size-6" /><p class="mt-3 font-semibold">Email</p><p class="text-sm text-neutral-600">contact&#64;example.com</p></a>
                <a href="tel:+233000000000" class="rounded-2xl border border-neutral-200 p-5 transition hover:border-ink"><app-icon name="info" class="size-6" /><p class="mt-3 font-semibold">Phone</p><p class="text-sm text-neutral-600">+233 000 000 000</p></a>
                <a href="https://wa.me/233555123456" target="_blank" rel="noopener noreferrer" class="rounded-2xl border border-neutral-200 p-5 transition hover:border-ink"><app-icon name="chat" class="size-6" /><p class="mt-3 font-semibold">WhatsApp</p><p class="text-sm text-neutral-600">Chat with us</p></a>
              </div>
              <p class="mt-6 text-sm text-neutral-600">Have an order question? Include your order number (e.g. TW-26ABC123) so we can help faster. You can find it in <a routerLink="/account" class="underline">My account</a>.</p>
            }
            @default {
              @if (content(); as c) {
                <h1 class="heading-display text-5xl">{{ c.title }}</h1>
                <p class="mt-3 text-lg text-neutral-700">{{ c.intro }}</p>
                @if (c.slug === 'delivery') {
                  <div class="mt-8 overflow-hidden rounded-2xl border border-neutral-200">
                    <table class="w-full text-left text-sm">
                      <thead class="bg-neutral-50 text-xs tracking-wide text-neutral-500 uppercase"><tr><th class="px-4 py-3">Option</th><th class="px-4 py-3">Time</th><th class="px-4 py-3">Cost</th></tr></thead>
                      <tbody>
                        @for (d of deliveryOptions(); track d.id) {
                          <tr class="border-t border-neutral-100"><td class="px-4 py-3"><strong>{{ d.label }}</strong><br /><span class="text-xs text-neutral-500">{{ d.detail }}</span></td><td class="px-4 py-3">{{ d.days[0] === d.days[1] ? d.days[0] : d.days[0] + '–' + d.days[1] }} business days</td><td class="px-4 py-3">{{ d.price ? (d.price | money) : 'Free' }}{{ d.id === 'standard' ? ' · free over ' + (freeThreshold() | money) : '' }}</td></tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
                <div class="mt-8 space-y-6">
                  @for (s of c.sections; track s.heading) {
                    <section>
                      <h2 class="text-lg font-semibold">{{ s.heading }}</h2>
                      <p class="mt-1.5 leading-relaxed text-neutral-700">{{ s.body }}</p>
                    </section>
                  }
                </div>
              } @else {
                <h1 class="heading-display text-4xl">Topic not found</h1>
                <p class="mt-3 text-neutral-600">Choose a topic from the menu, or <a routerLink="/help/contact" class="underline">contact us</a>.</p>
              }
            }
          }
          <div class="mt-12 rounded-2xl bg-paper p-6">
            <p class="font-semibold">Still need help?</p>
            <p class="mt-1 text-sm text-neutral-600">Our team usually replies within a few hours.</p>
            <a routerLink="/help/contact" class="btn-primary mt-4">Contact us</a>
          </div>
        </article>
      </div>
    </section>
  `,
})
export class Help {
  readonly topic = input.required<string>();
  private readonly title = inject(Title);

  protected readonly all = ALL;
  private readonly cart = inject(CartService);
  protected readonly deliveryOptions = this.cart.deliveryOptions;
  protected readonly freeThreshold = this.cart.freeDeliveryThreshold;
  protected readonly content = computed(() => TOPICS.find((t) => t.slug === this.topic()));

  constructor() {
    effect(() => {
      const name = ALL.find((t) => t.slug === this.topic())?.title ?? 'Help';
      this.title.setTitle(`${name} | Taweh Shops`);
    });
  }
}
