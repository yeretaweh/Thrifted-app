import { ChangeDetectionStrategy, Component, computed, effect, ElementRef, inject, input, output, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { MoneyPipe } from '../../pipes/money.pipe';
import { ProductService, Suggestions } from '../../services/product.service';
import { persistedSignal } from '../../services/storage';
import { Icon } from '../icon/icon';

const POPULAR = ['iPhone', 'Air Jordan', 'PlayStation 5', 'Vintage denim', 'MacBook', 'Floral dress', 'Gucci'];

interface Option {
  kind: 'product' | 'category' | 'brand' | 'term';
  label: string;
  run: () => void;
}

@Component({
  selector: 'app-search-bar',
  imports: [Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'relative block', '(document:click)': 'onDocumentClick($event)' },
  templateUrl: './search-bar.html',
})
export class SearchBar {
  readonly autofocus = input(false);
  readonly searched = output<void>();

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly productsSvc = inject(ProductService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly popular = POPULAR;
  protected readonly recent = persistedSignal<string[]>('recent_searches', []);
  protected readonly term = signal('');
  protected readonly open = signal(false);
  protected readonly active = signal(-1);

  /** Keep the box in sync with ?q= so the shopper sees what they searched for. */
  private readonly urlTerm = toSignal(this.route.queryParamMap.pipe(map((p) => p.get('q') ?? '')), { initialValue: '' });

  /** Answer from the API for the latest term (debounced). Until it arrives, the local snapshot answers instantly. */
  private readonly remote = signal<{ term: string; value: Suggestions } | null>(null);
  protected readonly suggestions = computed(() => {
    const r = this.remote();
    return r && r.term === this.term().trim() ? r.value : this.productsSvc.suggest(this.term());
  });
  protected readonly hasSuggestions = computed(() => {
    const s = this.suggestions();
    return s.products.length + s.categories.length + s.brands.length > 0;
  });

  /** Flat list of keyboard-navigable options, in display order. */
  protected readonly options = computed<Option[]>(() => {
    const t = this.term().trim();
    if (t.length < 2) {
      return [...this.recent(), ...POPULAR.filter((p) => !this.recent().includes(p))].map((label) => ({
        kind: 'term' as const,
        label,
        run: () => this.submit(label),
      }));
    }
    const s = this.suggestions();
    return [
      ...s.categories.map((c) => ({ kind: 'category' as const, label: this.categoryKey(c), run: () => this.go(this.categoryLink(c)) })),
      ...s.brands.map((b) => ({ kind: 'brand' as const, label: b, run: () => this.go(['/shop'], { brand: b }) })),
      ...s.products.map((p) => ({ kind: 'product' as const, label: p.id, run: () => this.go(['/products', p.id]) })),
    ];
  });

  constructor() {
    effect((onCleanup) => {
      const t = this.term().trim();
      if (t.length < 2) return;
      const timer = setTimeout(() => this.productsSvc.suggestRemote(t).then((value) => this.remote.set({ term: t, value })).catch(() => undefined), 180);
      onCleanup(() => clearTimeout(timer));
    });
    // Mirror ?q= whenever it changes via navigation.
    effect(() => {
      const t = this.urlTerm();
      untracked(() => this.term.set(t));
    });
  }

  protected categoryKey(c: { dept: string; slug: string; sub?: string }): string {
    return [c.dept, c.slug, c.sub].filter(Boolean).join('|');
  }

  protected categoryLink(c: { dept: string; slug: string; sub?: string }): string[] {
    return ['/shop', c.dept, c.slug, ...(c.sub ? [c.sub] : [])];
  }

  protected optionIndex(kind: Option['kind'], label: string): number {
    return this.options().findIndex((o) => o.kind === kind && o.label === label);
  }

  protected onInput(value: string): void {
    this.term.set(value);
    this.open.set(true);
    this.active.set(-1);
  }

  protected onKeydown(e: KeyboardEvent): void {
    const opts = this.options();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      this.open.set(true);
      this.active.set(Math.min(opts.length - 1, this.active() + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      this.active.set(Math.max(-1, this.active() - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = opts[this.active()];
      if (chosen && this.open()) chosen.run();
      else this.submit(this.term());
    } else if (e.key === 'Escape') {
      this.open.set(false);
    }
  }

  submit(value: string): void {
    const q = value.trim();
    if (!q) return;
    this.term.set(q);
    this.recent.update((list) => [q, ...list.filter((t) => t.toLowerCase() !== q.toLowerCase())].slice(0, 5));
    this.go(['/shop'], { q });
  }

  protected clearRecent(): void {
    this.recent.set([]);
  }

  protected go(commands: unknown[], queryParams?: Record<string, string>): void {
    this.open.set(false);
    this.active.set(-1);
    this.router.navigate(commands, { queryParams });
    this.searched.emit();
  }

  protected onDocumentClick(e: MouseEvent): void {
    if (!this.host.nativeElement.contains(e.target as Node)) this.open.set(false);
  }
}
