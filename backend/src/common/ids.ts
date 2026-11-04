import { randomCode } from './crypto';

export function slugify(text: string, max = 48): string {
  return (
    text
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, max)
      .replace(/-$/, '') || 'item'
  );
}

/** `TW-26` + 8 unambiguous characters, e.g. `TW-26K7Q2M9XA`. */
export const orderNumber = (now = new Date()): string => `TW-${String(now.getFullYear()).slice(2)}${randomCode(8)}`;

/** Payment references are unique per attempt so retries never collide. */
export const paymentReference = (orderNumber: string): string => `${orderNumber}-${randomCode(6)}`;
