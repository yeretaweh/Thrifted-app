import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { MessagesService } from '../../services/messages.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';
import { Avatar } from '../avatar/avatar';
import { Icon } from '../icon/icon';
import { Modal } from '../modal/modal';

/** "Message seller" button + composer. Guests are sent to sign in first; sellers can't message other shops. */
@Component({
  selector: 'app-contact-seller',
  imports: [FormsModule, Modal, Avatar, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button type="button" (click)="open()" [class]="buttonClass()">
      <app-icon name="chat" class="size-4" /> {{ label() }}
    </button>
    @if (composing()) {
      <app-modal label="Message seller" (close)="composing.set(false)">
        <form (submit)="$event.preventDefault(); send()" class="p-6 sm:p-8">
          @if (seller(); as s) {
            <div class="flex items-center gap-3 pr-8">
              <app-avatar [src]="s.avatar" [name]="s.name" class="size-12" />
              <div>
                <p class="font-semibold">Message {{ s.name }}</p>
                <p class="text-xs text-neutral-500">Usually replies {{ s.responseTime }}</p>
              </div>
            </div>
          }
          <p class="mt-4 rounded-xl bg-neutral-50 px-4 py-2.5 text-sm"><span class="text-neutral-500">About:</span> {{ subject() }}</p>
          <div class="mt-4 flex flex-wrap gap-2">
            @for (q of suggestions; track q) {
              <button type="button" (click)="body.set(q)" class="chip text-xs">{{ q }}</button>
            }
          </div>
          <label class="mt-4 block">
            <span class="label">Your message</span>
            <textarea [ngModel]="body()" (ngModelChange)="body.set($event)" name="body" rows="4" maxlength="2000" class="input" placeholder="Ask about sizing, condition, delivery…"></textarea>
          </label>
          <p class="mt-2 text-xs text-neutral-500">For your safety, keep payments on Taweh — never pay a seller directly.</p>
          <button type="submit" class="btn-primary mt-5 w-full" [disabled]="!body().trim()"><app-icon name="send" class="size-4" /> Send message</button>
        </form>
      </app-modal>
    }
  `,
})
export class ContactSeller {
  readonly sellerId = input.required<string>();
  readonly productId = input<string>();
  readonly subject = input.required<string>();
  readonly label = input('Message seller');
  readonly buttonClass = input('btn-outline px-4 py-2.5');

  private readonly auth = inject(AuthService);
  private readonly messages = inject(MessagesService);
  private readonly sellers = inject(SellersService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly composing = signal(false);
  protected readonly body = signal('');
  protected readonly seller = computed(() => this.sellers.byId(this.sellerId()));
  protected readonly suggestions = ['Is this still available?', 'Can you share exact measurements?', 'Could you send more photos?', 'Can I collect in person?'];

  protected open(): void {
    if (!this.auth.isLoggedIn()) {
      this.ui.toast('Sign in to message sellers', { tone: 'info' });
      this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
      return;
    }
    if (this.auth.role() === 'seller') {
      this.ui.toast('Seller accounts can’t message other shops. Use a buyer account.', { tone: 'error' });
      return;
    }
    const existing = this.messages.findThread(this.sellerId(), this.productId());
    if (existing) {
      this.router.navigate(['/account/messages', existing.id]);
      return;
    }
    this.composing.set(true);
  }

  protected readonly sending = signal(false);

  protected async send(): Promise<void> {
    if (this.sending()) return;
    this.sending.set(true);
    const result = await this.messages.start(this.sellerId(), this.body(), { productId: this.productId(), subject: this.subject() });
    this.sending.set(false);
    if (!result.ok) {
      this.ui.toast(result.error, { tone: 'error' });
      return;
    }
    this.composing.set(false);
    this.body.set('');
    this.ui.toast('Message sent');
    this.router.navigate(['/account/messages', result.conversation.id]);
  }

}
