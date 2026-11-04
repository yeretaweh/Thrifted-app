import { safeEqualHex, sha256 } from './crypto';
import { fromApi, toApi } from './enums';
import { orderNumber, paymentReference, slugify } from './ids';
import { formatCedis, fromMinor, toMinor } from './money';
import { cleanText } from './text';
import { GH_PHONE, PASSWORD } from './validation';

describe('common helpers', () => {
  it('converts money without floating-point drift', () => {
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(4200.5)).toBe(420_050);
    expect(fromMinor(39_550)).toBe(395.5);
    expect(formatCedis(40_000)).toBe('GH₵400');
    expect(formatCedis(12_345)).toBe('GH₵123.45');
  });

  it('maps enum casing at the API boundary', () => {
    expect(toApi('out_for_delivery')).toBe('out-for-delivery');
    expect(fromApi('brand-new')).toBe('brand_new');
  });

  it('builds slugs and references', () => {
    expect(slugify('  Ama’s Closet — Kumasi!! ')).toBe('ama-s-closet-kumasi');
    expect(slugify('Ñandú Café')).toBe('nandu-cafe');
    expect(slugify('***')).toBe('item');
    expect(orderNumber(new Date('2026-01-01'))).toMatch(/^TW-26[A-Z2-9]{8}$/);
    expect(paymentReference('TW-26ABCDEFGH')).toMatch(/^TW-26ABCDEFGH-[A-Z2-9]{6}$/);
  });

  it('cleans user text', () => {
    expect(cleanText('  hello\u0000   world  ')).toBe('hello world');
    expect(cleanText('line 1\r\n\r\n\r\n\r\nline 2\u0007', { multiline: true })).toBe('line 1\n\nline 2');
    expect(cleanText(42)).toBe(42);
  });

  it('compares digests in constant time and rejects malformed input', () => {
    expect(safeEqualHex(sha256('a'), sha256('a'))).toBe(true);
    expect(safeEqualHex(sha256('a'), sha256('b'))).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
    expect(safeEqualHex('abcd', 'abcdef')).toBe(false);
  });

  it('validates Ghanaian phone numbers and password strength', () => {
    for (const ok of ['0241234567', '+233241234567', '0501234567', '0201234567']) expect(GH_PHONE.test(ok)).toBe(true);
    for (const bad of ['0141234567', '024123456', '+234241234567']) expect(GH_PHONE.test(bad)).toBe(false);
    expect(PASSWORD.test('DemoPassword123')).toBe(true);
    expect(PASSWORD.test('password')).toBe(false);
    expect(PASSWORD.test('12345678')).toBe(false);
  });
});
