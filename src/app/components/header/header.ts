import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { filter } from 'rxjs';
import { DepartmentDef, FASHION_DEPARTMENTS, TECH } from '../../data/taxonomy';
import { photoUrl } from '../../data/images';
import { AuthService } from '../../services/auth.service';
import { HOME_FOR } from '../../services/auth.guard';
import { MessagesService } from '../../services/messages.service';
import { NotificationsService } from '../../services/notifications.service';
import { ThemeService } from '../../services/theme.service';
import { THEME_OPTIONS } from '../account/theme-picker';
import { Avatar } from '../avatar/avatar';
import { CartService } from '../../services/cart.service';
import { UiService } from '../../services/ui.service';
import { WishlistService } from '../../services/wishlist.service';
import { Icon } from '../icon/icon';
import { SearchBar } from '../search-bar/search-bar';

interface NavLink {
  label: string;
  link: string;
  highlight?: boolean;
}

const NAV_LINKS: NavLink[] = [
  { label: 'New In', link: '/collections/new-arrivals' },
  { label: 'Gaming', link: '/collections/gaming' },
  { label: 'Trending', link: '/collections/trending' },
  { label: 'Shoes', link: '/collections/shoes' },
  { label: 'Bags', link: '/collections/bags-backpacks' },
  { label: 'Watches', link: '/collections/watches' },
  { label: 'Jewelry', link: '/collections/jewelry' },
  { label: 'Vintage', link: '/collections/vintage' },
  { label: 'Unisex', link: '/shop/unisex' },
  { label: 'Style Looks', link: '/looks' },
  { label: 'Sale', link: '/collections/deals', highlight: true },
];

const PROMOS = [
  'Free standard delivery on orders over GH₵500',
  'Use code THRIFT10 for 10% off your order',
  'Every item quality-checked · 14-day returns',
];

@Component({
  selector: 'app-header',
  imports: [RouterLink, RouterLinkActive, Icon, SearchBar, Avatar, DatePipe],
  templateUrl: './header.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:scroll)': 'scrolled.set(windowScrollY() > 8)' },
})
export class Header {
  protected readonly auth = inject(AuthService);
  protected readonly cart = inject(CartService);
  protected readonly wishlist = inject(WishlistService);
  protected readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly theme = inject(ThemeService);
  protected readonly notifications = inject(NotificationsService);
  protected readonly messages = inject(MessagesService);
  protected readonly departments = FASHION_DEPARTMENTS;
  protected readonly tech = TECH;
  protected readonly themeOptions = THEME_OPTIONS;
  protected readonly themeOpen = signal(false);
  protected readonly bellOpen = signal(false);
  protected readonly dashboard = computed(() => (this.auth.role() ? HOME_FOR[this.auth.role()!] : '/login'));
  protected readonly themeIcon = computed(() => (this.theme.mode() === 'system' ? 'monitor' : this.theme.isDark() ? 'moon' : 'sun'));
  protected readonly navLinks = NAV_LINKS;
  protected readonly promos = PROMOS;

  protected readonly megaMenu = signal<DepartmentDef['slug'] | null>(null);
  protected readonly techImage = photoUrl('gadgetsFlatlay', { w: 480, h: 600 });
  protected readonly accountOpen = signal(false);
  protected readonly mobileSearch = signal(false);
  protected readonly mobileDept = signal<DepartmentDef['slug'] | null>('women');
  protected readonly scrolled = signal(false);

  private closeTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    this.router.events
      .pipe(
        filter((e) => e instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.closeAll());
  }

  protected windowScrollY(): number {
    return window.scrollY;
  }

  protected openNotification(id: string): void {
    this.notifications.markRead(id);
    this.bellOpen.set(false);
  }

  protected heroFor(d: DepartmentDef): string {
    return photoUrl(d.hero, { w: 480, h: 600 });
  }

  protected openMega(slug: DepartmentDef['slug']): void {
    clearTimeout(this.closeTimer);
    this.megaMenu.set(slug);
  }

  protected scheduleCloseMega(): void {
    clearTimeout(this.closeTimer);
    this.closeTimer = setTimeout(() => this.megaMenu.set(null), 120);
  }

  protected toggleMega(slug: DepartmentDef['slug']): void {
    this.megaMenu.set(this.megaMenu() === slug ? null : slug);
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    this.accountOpen.set(false);
    this.ui.toast('You have been logged out', { tone: 'info' });
    this.router.navigateByUrl('/');
  }

  protected closeAll(): void {
    this.megaMenu.set(null);
    this.accountOpen.set(false);
    this.themeOpen.set(false);
    this.bellOpen.set(false);
    this.mobileSearch.set(false);
    this.ui.mobileNavOpen.set(false);
  }
}
