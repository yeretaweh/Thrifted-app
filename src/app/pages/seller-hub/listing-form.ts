import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ConditionBadge } from '../../components/condition-badge/condition-badge';
import { Icon } from '../../components/icon/icon';
import { COLORS, CONDITIONS, DEPARTMENTS, SIZE_RANGES } from '../../data/taxonomy';
import { Condition, Department, SizeSystem } from '../../models/product';
import { MoneyPipe } from '../../pipes/money.pipe';
import { AuthService } from '../../services/auth.service';
import { ListingsService } from '../../services/listings.service';
import { SellersService } from '../../services/sellers.service';
import { UiService } from '../../services/ui.service';
import { processImage } from '../../utils/image';

const MAX_PHOTOS = 4;
const FASHION_SYSTEMS: { id: SizeSystem; label: string }[] = [
  { id: 'alpha', label: 'Clothing (XS–XXL)' },
  { id: 'waist', label: 'Waist (W26–W38)' },
  { id: 'shoe-women', label: "Women's shoes (EU)" },
  { id: 'shoe-men', label: "Men's shoes (EU)" },
  { id: 'one-size', label: 'One size' },
];

interface Draft {
  title: string;
  brand: string;
  /** Electronics & appliances. */
  model: string;
  warranty: string;
  department: Department;
  category: string;
  subcategories: string[];
  condition: Condition;
  conditionNote: string;
  price: number | null;
  originalPrice: number | null;
  description: string;
  material: string;
  sizeSystem: SizeSystem;
  optionLabel: string;
  stock: Record<string, number>;
  variants: { label: string; stock: number }[];
  colors: string[];
  specs: { label: string; value: string }[];
}

/** Create a new listing. Photos are compressed in the browser before saving. */
@Component({
  selector: 'app-listing-form',
  imports: [FormsModule, RouterLink, Icon, MoneyPipe, ConditionBadge],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './listing-form.html',
})
export class ListingForm {
  private readonly auth = inject(AuthService);
  private readonly listings = inject(ListingsService);
  private readonly sellers = inject(SellersService);
  private readonly ui = inject(UiService);
  private readonly router = inject(Router);

  protected readonly departments = DEPARTMENTS;
  protected readonly conditions = CONDITIONS;
  protected readonly colorNames = Object.keys(COLORS).filter((c) => c !== 'Multi');
  protected readonly fashionSystems = FASHION_SYSTEMS;

  private readonly shop = computed(() => this.sellers.byId(this.auth.user()?.sellerId));
  protected readonly f = signal<Draft>({
    title: '',
    brand: '',
    model: '',
    warranty: '',
    department: this.shop()?.focus === 'tech' ? 'tech' : 'women',
    category: '',
    subcategories: [],
    condition: 'excellent',
    conditionNote: '',
    price: null,
    originalPrice: null,
    description: '',
    material: '',
    sizeSystem: this.shop()?.focus === 'tech' ? 'variant' : 'alpha',
    optionLabel: 'Storage',
    stock: {},
    variants: [{ label: '', stock: 1 }],
    colors: ['Black'],
    specs: [{ label: '', value: '' }],
  });
  protected readonly photos = signal<string[]>([]);
  protected readonly uploading = signal(false);
  protected readonly errors = signal<string[]>([]);
  protected readonly submitted = signal(false);

  protected readonly isTech = computed(() => this.f().department === 'tech');
  protected readonly categories = computed(() => DEPARTMENTS.find((d) => d.slug === this.f().department)?.categories ?? []);
  protected readonly subcategories = computed(() => this.categories().find((c) => c.slug === this.f().category)?.subcategories ?? []);
  protected readonly sizeRange = computed(() => SIZE_RANGES[this.f().sizeSystem]);

  /** Option rows as they'll be saved. */
  private readonly sizes = computed(() => {
    const v = this.f();
    if (this.isTech()) {
      const rows = v.variants.filter((r) => r.label.trim());
      return rows.length ? rows.map((r) => ({ label: r.label.trim(), stock: Math.max(0, Math.floor(r.stock || 0)) })) : [{ label: 'One Size', stock: Math.max(0, Math.floor(v.variants[0]?.stock || 0)) }];
    }
    return this.sizeRange().filter((label) => (v.stock[label] ?? 0) > 0).map((label) => ({ label, stock: Math.floor(v.stock[label]) }));
  });

  protected set<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.f.update((v) => ({ ...v, [key]: value }));
  }

  protected setDepartment(d: Department): void {
    this.f.update((v) => ({ ...v, department: d, category: '', subcategories: [], sizeSystem: d === 'tech' ? 'variant' : 'alpha', stock: {} }));
  }

  protected toggle(key: 'subcategories' | 'colors', value: string): void {
    this.f.update((v) => ({ ...v, [key]: v[key].includes(value) ? v[key].filter((x) => x !== value) : [...v[key], value] }));
  }

  protected setStock(label: string, value: number): void {
    this.f.update((v) => ({ ...v, stock: { ...v.stock, [label]: Number(value) || 0 } }));
  }

  protected updateRow(key: 'variants' | 'specs', i: number, patch: object): void {
    this.f.update((v) => ({ ...v, [key]: (v[key] as object[]).map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  }

  protected addRow(key: 'variants' | 'specs'): void {
    this.f.update((v) => ({ ...v, [key]: [...(v[key] as object[]), key === 'variants' ? { label: '', stock: 1 } : { label: '', value: '' }] }));
  }

  protected removeRow(key: 'variants' | 'specs', i: number): void {
    this.f.update((v) => ({ ...v, [key]: (v[key] as object[]).filter((_, j) => j !== i) }));
  }

  protected async onPhotos(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const files = Array.from(input.files ?? []).slice(0, MAX_PHOTOS - this.photos().length);
    input.value = '';
    this.uploading.set(true);
    for (const file of files) {
      const result = await processImage(file, 800, 1000, 0.78);
      if (result.ok) this.photos.update((p) => [...p, result.dataUrl]);
      else this.ui.toast(result.error, { tone: 'error' });
    }
    this.uploading.set(false);
  }

  protected removePhoto(i: number): void {
    this.photos.update((p) => p.filter((_, j) => j !== i));
  }

  protected movePhoto(i: number, dir: -1 | 1): void {
    this.photos.update((p) => {
      const next = [...p];
      [next[i], next[i + dir]] = [next[i + dir], next[i]];
      return next;
    });
  }

  private validate(): string[] {
    const v = this.f();
    const errors: string[] = [];
    if (v.title.trim().length < 4) errors.push('Add a descriptive title (4+ characters).');
    if (!v.brand.trim()) errors.push('Add the brand (or “Unbranded”).');
    if (!v.category) errors.push('Choose a category.');
    if (this.isTech() && this.subcategories().length && !v.subcategories.length) errors.push('Pick at least one subcategory.');
    if (!(v.price && v.price > 0)) errors.push('Set a price.');
    if (v.originalPrice && v.price && v.originalPrice <= v.price) errors.push('The original price must be higher than your price.');
    if (!this.sizes().some((s) => s.stock > 0)) errors.push(this.isTech() ? 'Add at least one option with stock.' : 'Add stock for at least one size.');
    if (!v.colors.length) errors.push('Choose at least one colour.');
    if (v.description.trim().length < 20) errors.push('Write a description of at least 20 characters.');
    if (!this.photos().length) errors.push('Upload at least one photo.');
    return errors;
  }

  protected readonly saving = signal(false);

  protected async submit(): Promise<void> {
    if (this.saving()) return;
    this.submitted.set(true);
    const errors = this.validate();
    this.errors.set(errors);
    if (errors.length) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const v = this.f();
    const system: SizeSystem = this.isTech() ? (this.sizes()[0].label === 'One Size' ? 'one-size' : 'variant') : v.sizeSystem;
    this.saving.set(true);
    const result = await this.listings.create({
      title: v.title.trim(),
      brand: v.brand.trim(),
      model: this.isTech() ? v.model.trim() || undefined : undefined,
      warranty: this.isTech() ? v.warranty.trim() || undefined : undefined,
      department: v.department,
      category: v.category,
      subcategories: v.subcategories,
      description: v.description.trim(),
      material: v.material.trim() || '—',
      price: Math.round(v.price!),
      originalPrice: v.originalPrice ? Math.round(v.originalPrice) : undefined,
      condition: v.condition,
      conditionNote: v.conditionNote.trim(),
      sizeSystem: system,
      optionLabel: this.isTech() ? v.optionLabel.trim() || 'Option' : 'Size',
      sizes: this.sizes(),
      colors: v.colors,
      images: this.photos(),
      specs: v.specs.filter((s) => s.label.trim() && s.value.trim()).map((s) => ({ label: s.label.trim(), value: s.value.trim() })),
    });
    this.saving.set(false);
    if (!result.ok) {
      this.errors.set([result.error]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this.ui.toast('Your listing is live!', { image: this.photos()[0], action: { label: 'View', link: `/products/${result.id}` } });
    this.router.navigate(['/seller-hub/listings']);
  }
}
