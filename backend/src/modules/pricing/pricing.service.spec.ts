import { Promotion, ShippingMethod } from '@prisma/client';
import { addBusinessDays, PricingService } from './pricing.service';

const promo = (over: Partial<Promotion>): Promotion => ({
  id: 'p', code: 'X', description: '', type: 'percent', value: 10, minSubtotalMinor: null, maxDiscountMinor: null, startsAt: null, endsAt: null,
  maxRedemptions: null, perUserLimit: null, redemptionCount: 0, active: true, createdAt: new Date(), updatedAt: new Date(), ...over,
});
const method = (over: Partial<ShippingMethod> = {}): ShippingMethod => ({ code: 'standard', label: 'Standard', detail: '', priceMinor: 3500, minDays: 2, maxDays: 4, freeOverMinor: 50_000, regions: [], active: true, sortOrder: 0, ...over });

describe('PricingService', () => {
  const findPromo = jest.fn();
  const countRedemptions = jest.fn().mockResolvedValue(0);
  const prisma = { promotion: { findUnique: findPromo }, promotionRedemption: { count: countRedemptions } };
  const pricing = new PricingService(prisma as never);

  it('sums line totals in pesewas', () => {
    expect(pricing.subtotal([{ unitPriceMinor: 9950, quantity: 2 }, { unitPriceMinor: 100, quantity: 3 }])).toBe(20_200);
  });

  it('rounds percentage discounts to the nearest pesewa and caps them', () => {
    expect(pricing.discount(promo({ value: 15 }), 33_333)).toBe(5000);
    expect(pricing.discount(promo({ value: 50, maxDiscountMinor: 1000 }), 10_000)).toBe(1000);
    expect(pricing.discount(promo({ type: 'fixed', value: 5000 }), 3000)).toBe(3000); // never more than the subtotal
    expect(pricing.discount(null, 10_000)).toBe(0);
  });

  it('gives free standard delivery at the threshold, measured after the discount', () => {
    expect(pricing.shippingCost(method(), 49_999)).toBe(3500);
    expect(pricing.shippingCost(method(), 50_000)).toBe(0);
    expect(pricing.shippingCost(method({ code: 'express', priceMinor: 6000, freeOverMinor: null }), 1_000_000)).toBe(6000);
  });

  it('validates promotion state, dates, caps and minimum subtotal', async () => {
    const check = (p: Promotion | null, subtotal = 100_000) => {
      findPromo.mockResolvedValueOnce(p);
      return pricing.validatePromotion('x', 'u', subtotal);
    };
    await expect(check(null)).rejects.toMatchObject({ code: 'PROMO_INVALID' });
    await expect(check(promo({ active: false }))).rejects.toMatchObject({ code: 'PROMO_INVALID' });
    await expect(check(promo({ startsAt: new Date(Date.now() + 60_000) }))).rejects.toMatchObject({ code: 'PROMO_INVALID' });
    await expect(check(promo({ endsAt: new Date(Date.now() - 60_000) }))).rejects.toMatchObject({ code: 'PROMO_EXPIRED' });
    await expect(check(promo({ maxRedemptions: 5, redemptionCount: 5 }))).rejects.toMatchObject({ code: 'PROMO_EXHAUSTED' });
    await expect(check(promo({ minSubtotalMinor: 40_000 }), 39_999)).rejects.toMatchObject({ code: 'PROMO_MIN_SUBTOTAL', message: expect.stringContaining('GH₵400') });
    countRedemptions.mockResolvedValueOnce(1);
    await expect(check(promo({ perUserLimit: 1 }))).rejects.toMatchObject({ code: 'PROMO_USED' });
    await expect(check(promo({}))).resolves.toMatchObject({ code: 'X' });
  });

  it('drops a promo that no longer qualifies instead of failing the quote', async () => {
    findPromo.mockResolvedValueOnce(promo({ minSubtotalMinor: 100_000 }));
    const q = await pricing.quote({ lines: [{ unitPriceMinor: 30_000, quantity: 1 }], promoCode: 'X', userId: 'u', method: method() });
    expect(q).toMatchObject({ subtotalMinor: 30_000, discountMinor: 0, shippingMinor: 3500, totalMinor: 33_500, promotion: null });
    expect(q.promoNote).toMatch(/at least/);
  });

  it('skips Sundays when estimating delivery', () => {
    const saturday = new Date('2026-11-07T10:00:00');
    expect(addBusinessDays(saturday, 1).getDay()).toBe(1); // Monday
    expect(addBusinessDays(saturday, 2).getDay()).toBe(2);
  });
});
