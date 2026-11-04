import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { Conversation, MessagesService } from '../../services/messages.service';
import { NotificationsService } from '../../services/notifications.service';
import { ProductService } from '../../services/product.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';
import { Avatar } from '../avatar/avatar';
import { Icon } from '../icon/icon';

/** Conversation list + thread, used by both the buyer dashboard and Seller Hub. */
@Component({
  selector: 'app-messages-view',
  imports: [RouterLink, FormsModule, DatePipe, MoneyPipe, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './messages-view.html',
})
export class MessagesView {
  /** Selected conversation id from the route. */
  readonly id = input<string>();
  readonly basePath = input.required<string>();

  protected readonly messages = inject(MessagesService);
  protected readonly auth = inject(AuthService);
  private readonly sellers = inject(SellersService);
  private readonly products = inject(ProductService);
  private readonly notifications = inject(NotificationsService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');

  protected readonly draft = signal('');
  protected readonly isSeller = computed(() => this.auth.role() === 'seller');
  protected readonly active = computed(() => (this.id() ? this.messages.byId(this.id()!) : undefined));
  /** Ids the API refused (not ours, or gone). */
  private readonly missing = signal<Set<string>>(new Set());
  protected readonly notFound = computed(() => !!this.id() && this.missing().has(this.id()!));
  protected readonly sending = signal(false);

  constructor() {
    // Load the full history whenever a thread is opened.
    effect(() => {
      const id = this.id();
      if (!id) return;
      untracked(() => this.messages.open(id).then((ok) => !ok && this.missing.update((s) => new Set(s).add(id))));
    });
    // Opening a thread marks it (and its notifications) read, and scrolls to the latest message.
    effect(() => {
      const c = this.active();
      const count = c?.messages.length;
      untracked(() => {
        if (!c) return;
        this.messages.markRead(c.id);
        this.notifications.markReadByLink(`${this.basePath()}/${c.id}`);
        queueMicrotask(() => this.scroller()?.nativeElement.scrollTo({ top: 1e9, behavior: count && count > 1 ? 'smooth' : 'auto' }));
      });
    });
  }

  protected counterpart(c: Conversation): { name: string; avatar?: string; sub: string } {
    if (this.isSeller()) return { name: c.buyerName, sub: 'Buyer' };
    const s = this.sellers.byId(c.sellerId);
    return { name: s?.name ?? 'Seller', avatar: s?.avatar, sub: s?.location ?? '' };
  }

  protected product(c: Conversation) {
    return c.productId ? this.products.findById(c.productId) : null;
  }

  protected preview(c: Conversation): string {
    const last = c.messages[c.messages.length - 1];
    const mine = (last.from === 'seller') === this.isSeller();
    return (mine ? 'You: ' : '') + last.body;
  }

  protected isMine(from: 'buyer' | 'seller'): boolean {
    return (from === 'seller') === this.isSeller();
  }

  protected async send(): Promise<void> {
    const c = this.active();
    if (!c || this.sending()) return;
    this.sending.set(true);
    const result = await this.messages.send(c.id, this.draft());
    this.sending.set(false);
    if (!result.ok) {
      this.ui.toast(result.error, { tone: 'error' });
      return;
    }
    this.draft.set('');
  }

  protected onKeydown(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      this.send();
    }
  }

  protected back(): void {
    this.router.navigate([this.basePath()]);
  }
}
