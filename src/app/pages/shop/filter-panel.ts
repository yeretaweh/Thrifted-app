import { ChangeDetectionStrategy, Component, computed, effect, input, output, signal, untracked } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Icon } from '../../components/icon/icon';
import { PRICE_BANDS } from '../../data/taxonomy';
import { MoneyPipe } from '../../pipes/money.pipe';
import { Facets, FacetValue } from '../../services/product.service';

export interface FilterState {
  categories: string[];
  departments: string[];
  sizes: string[];
  colors: string[];
  brands: string[];
  conditions: string[];
  min?: number;
  max?: number;
  inStock: boolean;
  onSale: boolean;
}

type ListKey = 'categories' | 'departments' | 'sizes' | 'colors' | 'brands' | 'conditions';

@Component({
  selector: 'app-filter-panel',
  imports: [FormsModule, NgTemplateOutlet, Icon, MoneyPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './filter-panel.html',
})
export class FilterPanel {
  readonly facets = input.required<Facets>();
  readonly state = input.required<FilterState>();
  readonly showCategories = input(true);
  readonly showDepartments = input(true);
  readonly changed = output<Partial<FilterState>>();

  protected readonly bands = PRICE_BANDS;
  protected readonly collapsed = signal<Record<string, boolean>>({});
  protected readonly brandQuery = signal('');
  protected readonly showAllBrands = signal(false);
  protected readonly minInput = signal<number | null>(null);
  protected readonly maxInput = signal<number | null>(null);

  protected readonly visibleBrands = computed(() => {
    const q = this.brandQuery().trim().toLowerCase();
    const list = this.facets().brands.filter((b) => !q || b.label.toLowerCase().includes(q));
    return q || this.showAllBrands() ? list : list.slice(0, 8);
  });

  protected readonly sizeGroups = computed(() => {
    const groups: { label: string; values: FacetValue[] }[] = [
      { label: 'Clothing', values: [] },
      { label: 'Waist', values: [] },
      { label: 'Shoes', values: [] },
      { label: 'Accessories', values: [] },
      { label: 'Options', values: [] },
    ];
    const alpha = new Set(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
    for (const s of this.facets().sizes) {
      const i = /^W\d+$/.test(s.value) ? 1 : s.value.startsWith('EU ') ? 2 : s.value === 'One Size' ? 3 : alpha.has(s.value) ? 0 : 4;
      groups[i].values.push(s);
    }
    return groups.filter((g) => g.values.length);
  });

  protected readonly sizeTitle = computed(() => {
    const labels = this.sizeGroups().map((g) => g.label);
    return labels.every((l) => l === 'Options') ? 'Options' : labels.includes('Options') ? 'Size & options' : 'Size';
  });

  constructor() {
    effect(() => {
      const { min, max } = this.state();
      untracked(() => {
        this.minInput.set(min ?? null);
        this.maxInput.set(max ?? null);
      });
    });
  }

  protected isOpen(section: string): boolean {
    return !this.collapsed()[section];
  }

  protected toggleSection(section: string): void {
    this.collapsed.update((c) => ({ ...c, [section]: !c[section] }));
  }

  protected has(key: ListKey, value: string): boolean {
    return this.state()[key].includes(value);
  }

  protected toggle(key: ListKey, value: string): void {
    const current = this.state()[key];
    this.changed.emit({ [key]: current.includes(value) ? current.filter((v) => v !== value) : [...current, value] });
  }

  protected bandActive(b: { min?: number; max?: number }): boolean {
    return this.state().min === b.min && this.state().max === b.max;
  }

  protected setBand(b: { min?: number; max?: number }): void {
    this.changed.emit(this.bandActive(b) ? { min: undefined, max: undefined } : { min: b.min, max: b.max });
  }

  protected applyPrice(): void {
    let min = this.minInput() || undefined;
    let max = this.maxInput() || undefined;
    if (min && max && min > max) [min, max] = [max, min];
    this.changed.emit({ min, max });
  }
}
