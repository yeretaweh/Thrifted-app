import { Component, HostListener, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { OrderView, SellerDomainView } from './core/models';
import { ShopStore, hostFor, lookFor, money, sizeFor } from './core/shop.store';
import { ProductArt } from './shared/product-art';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, FormsModule, ProductArt],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  readonly shop = inject(ShopStore);
  readonly hostFor = hostFor;
  readonly lookFor = lookFor;
  readonly money = money;
  readonly sizeFor = sizeFor;

  readonly email = signal('');
  readonly placing = signal(false);
  readonly checkoutError = signal<string | null>(null);
  readonly confirmation = signal<OrderView | null>(null);

  constructor() {
    void this.shop.boot();
  }

  @HostListener('document:keydown.escape')
  closeAll(): void {
    this.shop.bagOpen.set(false);
    this.shop.quickViewId.set(null);
    this.shop.switcherOpen.set(false);
  }

  openBag(): void {
    this.confirmation.set(null);
    this.checkoutError.set(null);
    this.shop.quickViewId.set(null);
    this.shop.switcherOpen.set(false);
    this.shop.bagOpen.set(true);
  }

  async placeOrder(): Promise<void> {
    this.checkoutError.set(null);
    const email = this.email().trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      this.checkoutError.set('That email does not look right.');
      return;
    }
    this.placing.set(true);
    try {
      this.confirmation.set(await this.shop.checkout(email));
      this.email.set('');
    } catch (err) {
      this.checkoutError.set(err instanceof Error ? err.message : 'Could not place the order.');
    } finally {
      this.placing.set(false);
    }
  }

  addFromQuickView(): void {
    const p = this.shop.quickView();
    if (p && this.shop.addToBag(p)) {
      this.shop.quickViewId.set(null);
      this.openBag();
    }
  }

  domainState(d: SellerDomainView): 'live' | 'idle' | 'off' {
    if (!d.enabled) return 'off';
    return d.deployed ? 'live' : 'idle';
  }

  domainLabel(d: SellerDomainView): string {
    const state = this.domainState(d);
    return `${d.domain}: ${state === 'live' ? 'deployed' : state === 'idle' ? 'not deployed yet' : 'disabled'}`;
  }
}
