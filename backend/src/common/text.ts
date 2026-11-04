/**
 * Plain-text hygiene for user-supplied strings: trims, removes control
 * characters (except newlines/tabs where allowed) and collapses runs of blank
 * lines. Output is always rendered as text by the storefront (Angular escapes
 * interpolations), so HTML is not stripped — it simply never executes.
 */
export function cleanText(value: unknown, { multiline = false }: { multiline?: boolean } = {}): unknown {
  if (typeof value !== 'string') return value;
  const pattern = multiline ? /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
  let out = value.replace(pattern, multiline ? '' : ' ').trim();
  if (multiline) out = out.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  else out = out.replace(/\s{2,}/g, ' ');
  return out;
}

import { Transform } from 'class-transformer';

/** DTO decorator: normalise a single-line string field. */
export const Clean = () => Transform(({ value }) => cleanText(value));
/** DTO decorator: normalise a multi-line string field (descriptions, messages). */
export const CleanMultiline = () => Transform(({ value }) => cleanText(value, { multiline: true }));
/** DTO decorator: trim and lower-case (emails, codes compared case-insensitively). */
export const Lower = () => Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value));
