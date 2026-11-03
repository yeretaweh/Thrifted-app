import { ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal } from '@angular/core';

/** Counts down to local midnight, when the daily flash deals rotate. */
export function nextMidnight(now = new Date()): number {
  const d = new Date(now);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

@Component({
  selector: 'app-countdown',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'inline-flex items-center gap-1.5', role: 'timer', '[attr.aria-label]': 'label()' },
  template: `
    @for (part of parts(); track part.unit; let last = $last) {
      <span class="flex min-w-11 flex-col items-center rounded-lg bg-white/10 px-2 py-1.5 tabular-nums ring-1 ring-white/15">
        <span class="text-lg leading-none font-bold">{{ part.value }}</span>
        <span class="mt-0.5 text-[9px] tracking-widest uppercase opacity-70">{{ part.unit }}</span>
      </span>
      @if (!last) {
        <span class="font-bold opacity-60">:</span>
      }
    }
  `,
})
export class Countdown {
  private readonly now = signal(Date.now());
  private readonly target = signal(nextMidnight());

  private readonly remaining = computed(() => Math.max(0, this.target() - this.now()));
  protected readonly parts = computed(() => {
    const s = Math.floor(this.remaining() / 1000);
    const pad = (n: number) => String(n).padStart(2, '0');
    return [
      { unit: 'hrs', value: pad(Math.floor(s / 3600)) },
      { unit: 'min', value: pad(Math.floor((s % 3600) / 60)) },
      { unit: 'sec', value: pad(s % 60) },
    ];
  });
  protected readonly label = computed(() => {
    const [h, m] = this.parts();
    return `Deals end in ${Number(h.value)} hours and ${Number(m.value)} minutes`;
  });

  constructor() {
    const id = setInterval(() => {
      const now = Date.now();
      if (now >= this.target()) this.target.set(nextMidnight());
      this.now.set(now);
    }, 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(id));
  }
}
