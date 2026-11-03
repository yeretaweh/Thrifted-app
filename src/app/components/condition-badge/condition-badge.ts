import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Condition } from '../../models/product';
import { conditionDef } from '../../data/taxonomy';

@Component({
  selector: 'app-condition-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="inline-flex items-center gap-1.5 rounded-full font-medium ring-1 ring-inset"
      [class]="def().badge + (size() === 'sm' ? ' px-2 py-0.5 text-[11px]' : ' px-3 py-1 text-xs')"
      [attr.title]="def().description"
    >
      <span class="size-1.5 rounded-full" [class]="def().dot"></span>
      {{ def().label }}
    </span>
  `,
})
export class ConditionBadge {
  readonly condition = input.required<Condition>();
  readonly size = input<'sm' | 'md'>('sm');
  protected readonly def = computed(() => conditionDef(this.condition()));
}
