import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { persistedSignal } from '../../services/storage';
import { UiService } from '../../services/ui.service';
import { Icon, IconName } from '../icon/icon';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

@Component({
  selector: 'app-footer',
  imports: [RouterLink, FormsModule, Icon],
  templateUrl: './footer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Footer {
  protected readonly ui = inject(UiService);
  protected readonly year = new Date().getFullYear();
  protected readonly email = signal('');
  protected readonly error = signal('');
  protected readonly subscribers = persistedSignal<string[]>('newsletter', []);
  protected readonly subscribed = signal(false);

  protected readonly columns: { title: string; links: { label: string; link: string }[] }[] = [
    {
      title: 'Help & support',
      links: [
        { label: 'Contact us', link: '/help/contact' },
        { label: 'Delivery information', link: '/help/delivery' },
        { label: 'Returns & refunds', link: '/help/returns' },
        { label: 'Size guide', link: '/help/size-guide' },
        { label: 'Track my order', link: '/account' },
        { label: 'FAQs', link: '/help/faq' },
      ],
    },
    {
      title: 'Shop',
      links: [
        { label: 'Women', link: '/shop/women' },
        { label: 'Men', link: '/shop/men' },
        { label: 'Unisex', link: '/shop/unisex' },
        { label: 'Tech & Electronics', link: '/shop/tech' },
        { label: 'New arrivals', link: '/collections/new-arrivals' },
        { label: 'Vintage', link: '/collections/vintage' },
        { label: 'Sale', link: '/collections/deals' },
      ],
    },
    {
      title: 'Taweh Shops',
      links: [
        { label: 'About us', link: '/about' },
        { label: 'Sell with us', link: '/help/sell' },
        { label: 'Seller Hub', link: '/seller-hub' },
        { label: 'Our sellers', link: '/sellers' },
        { label: 'Style looks', link: '/looks' },
        { label: 'Authenticity promise', link: '/help/authenticity' },
      ],
    },
    {
      title: 'Policies',
      links: [
        { label: 'Terms of service', link: '/help/terms' },
        { label: 'Privacy policy', link: '/help/privacy' },
        { label: 'Cookie policy', link: '/help/cookies' },
        { label: 'Buyer protection', link: '/help/buyer-protection' },
      ],
    },
  ];

  protected readonly socials: { name: string; icon: IconName; url: string }[] = [
    { name: 'Instagram', icon: 'instagram', url: 'https://www.instagram.com/' },
    { name: 'TikTok', icon: 'tiktok', url: 'https://www.tiktok.com/' },
    { name: 'X', icon: 'x-social', url: 'https://x.com/' },
    { name: 'Facebook', icon: 'facebook', url: 'https://www.facebook.com/' },
  ];

  protected subscribe(): void {
    const value = this.email().trim().toLowerCase();
    if (!EMAIL.test(value)) {
      this.error.set('Please enter a valid email address.');
      return;
    }
    this.error.set('');
    if (!this.subscribers().includes(value)) this.subscribers.update((s) => [...s, value]);
    this.subscribed.set(true);
    this.email.set('');
    this.ui.toast("You're subscribed — look out for new drops in your inbox.");
  }
}
