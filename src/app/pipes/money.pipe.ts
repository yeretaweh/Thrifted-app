import { Pipe, PipeTransform } from '@angular/core';

const whole = new Intl.NumberFormat('en-GH', { maximumFractionDigits: 0 });
const fractional = new Intl.NumberFormat('en-GH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Ghana cedi formatting: whole amounts drop the decimals (GH₵1,250), others keep two (GH₵45.50). */
export function formatMoney(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `GH₵${(Number.isInteger(rounded) ? whole : fractional).format(rounded)}`;
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(value: number | null | undefined): string {
    return value == null ? '' : formatMoney(value);
  }
}
