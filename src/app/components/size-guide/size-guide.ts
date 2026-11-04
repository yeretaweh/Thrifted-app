import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SizeSystem } from '../../models/product';
import { UiService } from '../../services/ui.service';
import { Icon } from '../icon/icon';
import { Modal } from '../modal/modal';

type Tab = 'tops' | 'bottoms' | 'shoes';
type Fit = 'women' | 'men';

interface Row {
  size: string;
  cells: string[];
  /** Upper bound (cm) of the primary measurement, used by the size finder. */
  max: number;
}

const TOPS: Record<Fit, { headers: string[]; rows: Row[] }> = {
  men: {
    headers: ['Size', 'Chest (cm)', 'Waist (cm)', 'UK / US'],
    rows: [
      { size: 'XS', cells: ['86–91', '71–76', '34–36'], max: 91 },
      { size: 'S', cells: ['91–96', '76–81', '36–38'], max: 96 },
      { size: 'M', cells: ['96–101', '81–86', '38–40'], max: 101 },
      { size: 'L', cells: ['101–106', '86–91', '40–42'], max: 106 },
      { size: 'XL', cells: ['106–111', '91–96', '42–44'], max: 111 },
      { size: 'XXL', cells: ['111–116', '96–101', '44–46'], max: 116 },
    ],
  },
  women: {
    headers: ['Size', 'Bust (cm)', 'Waist (cm)', 'Hip (cm)', 'UK'],
    rows: [
      { size: 'XS', cells: ['78–82', '60–64', '86–90', '6'], max: 82 },
      { size: 'S', cells: ['82–87', '64–69', '90–95', '8–10'], max: 87 },
      { size: 'M', cells: ['87–92', '69–74', '95–100', '12'], max: 92 },
      { size: 'L', cells: ['92–97', '74–79', '100–105', '14'], max: 97 },
      { size: 'XL', cells: ['97–102', '79–84', '105–110', '16'], max: 102 },
      { size: 'XXL', cells: ['102–107', '84–89', '110–115', '18'], max: 107 },
    ],
  },
};

const BOTTOMS = {
  headers: ['Size', 'Waist (cm)', 'Waist (in)', "Women's UK"],
  rows: [
    { size: 'W26', cells: ['66', '26', '8'], max: 68 },
    { size: 'W28', cells: ['71', '28', '10'], max: 73 },
    { size: 'W30', cells: ['76', '30', '12'], max: 78 },
    { size: 'W32', cells: ['81', '32', '14'], max: 83 },
    { size: 'W34', cells: ['86', '34', '16'], max: 88 },
    { size: 'W36', cells: ['91', '36', '18'], max: 94 },
    { size: 'W38', cells: ['97', '38', '20'], max: 99 },
  ] as Row[],
};

const SHOES = {
  headers: ['EU', 'UK', 'US Men', 'US Women', 'Foot length (cm)'],
  rows: [
    { size: 'EU 36', cells: ['3.5', '—', '6', '22.9'], max: 23.2 },
    { size: 'EU 37', cells: ['4', '—', '6.5', '23.5'], max: 23.8 },
    { size: 'EU 38', cells: ['5', '—', '7.5', '24.1'], max: 24.4 },
    { size: 'EU 39', cells: ['6', '6.5', '8.5', '24.8'], max: 25.1 },
    { size: 'EU 40', cells: ['6.5', '7', '9', '25.4'], max: 25.7 },
    { size: 'EU 41', cells: ['7.5', '8', '10', '26.0'], max: 26.3 },
    { size: 'EU 42', cells: ['8', '8.5–9', '10.5', '26.7'], max: 27 },
    { size: 'EU 43', cells: ['9', '9.5–10', '11.5', '27.3'], max: 27.6 },
    { size: 'EU 44', cells: ['9.5', '10.5', '12', '27.9'], max: 28.2 },
    { size: 'EU 45', cells: ['10.5', '11.5', '—', '28.6'], max: 28.9 },
    { size: 'EU 46', cells: ['11', '12', '—', '29.2'], max: 29.6 },
  ] as Row[],
};

const TABS: { id: Tab; label: string }[] = [
  { id: 'tops', label: 'Clothing' },
  { id: 'bottoms', label: 'Jeans & trousers' },
  { id: 'shoes', label: 'Shoes' },
];

/** Size charts with a measurement-based size finder. Used in the modal and on the help page. */
@Component({
  selector: 'app-size-guide-content',
  imports: [FormsModule, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="tablist" class="flex gap-1 rounded-full bg-neutral-100 p-1">
      @for (t of tabs; track t.id) {
        <button type="button" role="tab" [attr.aria-selected]="tab() === t.id" (click)="tab.set(t.id)" class="flex-1 rounded-full px-3 py-2 text-sm font-medium transition" [class]="tab() === t.id ? 'bg-white shadow-sm' : 'text-neutral-600 hover:text-ink'">
          {{ t.label }}
        </button>
      }
    </div>

    @if (tab() === 'tops') {
      <div class="mt-4 flex gap-4 text-sm">
        @for (f of fits; track f) {
          <label class="flex cursor-pointer items-center gap-2">
            <input type="radio" name="fit" [value]="f" [ngModel]="fit()" (ngModelChange)="fit.set($event)" class="accent-ink" />
            {{ f === 'men' ? "Men's" : "Women's" }}
          </label>
        }
      </div>
    }

    <div class="mt-4 overflow-x-auto rounded-xl border border-neutral-200">
      <table class="w-full text-left text-sm">
        <thead class="bg-neutral-50 text-xs tracking-wide text-neutral-500 uppercase">
          <tr>
            @for (h of table().headers; track h) {
              <th class="px-3 py-2.5 font-semibold whitespace-nowrap">{{ h }}</th>
            }
          </tr>
        </thead>
        <tbody>
          @for (r of table().rows; track r.size) {
            <tr class="border-t border-neutral-100" [class]="r.size === match() ? 'bg-brand-50 font-semibold' : ''">
              <td class="px-3 py-2.5 font-semibold whitespace-nowrap">{{ r.size }}</td>
              @for (c of r.cells; track $index) {
                <td class="px-3 py-2.5 whitespace-nowrap text-neutral-700">{{ c }}</td>
              }
            </tr>
          }
        </tbody>
      </table>
    </div>

    <div class="mt-5 rounded-xl bg-neutral-50 p-4">
      <p class="flex items-center gap-2 text-sm font-semibold"><app-icon name="ruler" class="size-4" /> Find my size</p>
      <label class="mt-3 flex flex-wrap items-center gap-3 text-sm">
        <span class="text-neutral-600">{{ finderLabel() }}</span>
        <input type="number" inputmode="decimal" min="0" step="0.5" [ngModel]="measurement()" (ngModelChange)="measurement.set($event)" class="input w-28 py-2" placeholder="cm" />
        @if (measurement()) {
          @if (match(); as m) {
            <span class="rounded-full bg-ink px-3 py-1 font-semibold text-white">We recommend {{ m }}</span>
          } @else {
            <span class="text-neutral-500">Outside our size range — check the item's measurements in the listing.</span>
          }
        }
      </label>
      <p class="mt-3 text-xs leading-relaxed text-neutral-500">{{ howTo() }} Pre-loved items can vary slightly from brand standards — sellers list exact measurements where available.</p>
    </div>
  `,
})
export class SizeGuideContent {
  readonly system = input<SizeSystem | undefined>(undefined);

  protected readonly tabs = TABS;
  protected readonly fits: Fit[] = ['women', 'men'];
  protected readonly tab = signal<Tab>('tops');
  protected readonly fit = signal<Fit>('women');
  protected readonly measurement = signal<number | null>(null);

  protected readonly table = computed(() =>
    this.tab() === 'tops' ? TOPS[this.fit()] : this.tab() === 'bottoms' ? BOTTOMS : SHOES,
  );
  protected readonly finderLabel = computed(() =>
    this.tab() === 'tops' ? (this.fit() === 'men' ? 'Chest (cm)' : 'Bust (cm)') : this.tab() === 'bottoms' ? 'Waist (cm)' : 'Foot length (cm)',
  );
  protected readonly howTo = computed(() =>
    this.tab() === 'tops'
      ? 'Measure around the fullest part of your chest, keeping the tape horizontal.'
      : this.tab() === 'bottoms'
        ? 'Measure around your natural waistline, just above the belly button.'
        : 'Stand on paper, mark your heel and longest toe, and measure the distance.',
  );
  protected readonly match = computed(() => {
    const m = Number(this.measurement());
    if (!m) return null;
    const rows = this.table().rows;
    const first = rows[0];
    // Allow a little room below the smallest size.
    if (m < first.max - (this.tab() === 'shoes' ? 1.5 : 10)) return null;
    return rows.find((r) => m <= r.max)?.size ?? null;
  });

  constructor() {
    effect(() => {
      const sys = this.system();
      untracked(() => {
        if (sys === 'waist') this.tab.set('bottoms');
        else if (sys === 'shoe-men' || sys === 'shoe-women') this.tab.set('shoes');
        else this.tab.set('tops');
        if (sys === 'shoe-men') this.fit.set('men');
      });
    });
    effect(() => {
      this.tab();
      this.fit();
      untracked(() => this.measurement.set(null));
    });
  }
}

@Component({
  selector: 'app-size-guide',
  imports: [Modal, SizeGuideContent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (ui.sizeGuide().open) {
      <app-modal label="Size guide" widthClass="sm:max-w-2xl" (close)="ui.closeSizeGuide()">
        <div class="p-6 sm:p-8">
          <h2 class="heading-display text-3xl">Size guide</h2>
          <p class="mt-1 mb-5 text-sm text-neutral-600">Find your fit across clothing, denim and shoes.</p>
          <app-size-guide-content [system]="ui.sizeGuide().system" />
        </div>
      </app-modal>
    }
  `,
})
export class SizeGuide {
  protected readonly ui = inject(UiService);
}
