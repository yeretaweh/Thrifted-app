import { Injectable } from '@nestjs/common';
import { Promotion, ShippingMethod } from '@prisma/client';
import { Errors } from '../../common/errors';
import { formatCedis, fromMinor } from '../../common/money';
import { PrismaService, Tx } from '../../prisma/prisma.service';

export interface PricedLine {
  unitPriceMinor: number;
  quantity: number;
}

export interface Totals {
  subtotalMinor: number;
  discountMinor: number;
  shippingMinor: number;
  totalMinor: number;
  promotion: Promotion | null;
  /** Why a stored promo code isn't being applied right now (e.g. subtotal too low). */
  promoNote?: string;
}

/**
 * The only place money is calculated. Cart summaries, checkout quotes and
 * order creation all call this, always with prices read from the database —
 * totals sent by a client are never used.
 */
@Injectable()
export class PricingService {
  constructor(private readonly prisma: PrismaService) {}

  subtotal(lines: PricedLine[]): number {
    return lines.reduce((s, l) => s + l.unitPriceMinor * l.quantity, 0);
  }

  /** Throws a user-facing error explaining why the code can't be used. */
  async validatePromotion(code: string, userId: string, subtotalMinor: number, tx: Tx = this.prisma): Promise<Promotion> {
    const promo = await tx.promotion.findUnique({ where: { code: code.trim().toUpperCase() } });
    const now = new Date();
    if (!promo || !promo.active || (promo.startsAt && promo.startsAt > now)) throw Errors.badRequest('PROMO_INVALID', "That code isn't valid.");
    if (promo.endsAt && promo.endsAt < now) throw Errors.badRequest('PROMO_EXPIRED', 'That code has expired.');
    if (promo.maxRedemptions !== null && promo.redemptionCount >= promo.maxRedemptions) throw Errors.badRequest('PROMO_EXHAUSTED', 'That code has been fully redeemed.');
    if (promo.perUserLimit !== null) {
      const used = await tx.promotionRedemption.count({ where: { promotionId: promo.id, userId } });
      if (used >= promo.perUserLimit) throw Errors.badRequest('PROMO_USED', 'You have already used this code.');
    }
    if (promo.minSubtotalMinor && subtotalMinor < promo.minSubtotalMinor) {
      throw Errors.badRequest('PROMO_MIN_SUBTOTAL', `${promo.code} needs a subtotal of at least ${formatCedis(promo.minSubtotalMinor)}.`);
    }
    return promo;
  }

  discount(promo: Promotion | null, subtotalMinor: number): number {
    if (!promo) return 0;
    let d = promo.type === 'percent' ? Math.round((subtotalMinor * promo.value) / 100) : promo.value;
    if (promo.maxDiscountMinor) d = Math.min(d, promo.maxDiscountMinor);
    return Math.max(0, Math.min(d, subtotalMinor));
  }

  async shippingMethods(region?: string) {
    const methods = await this.prisma.shippingMethod.findMany({ where: { active: true }, orderBy: { sortOrder: 'asc' } });
    return methods.map((m) => ({ ...this.toShippingDto(m), available: !region || this.availableIn(m, region) }));
  }

  async shippingMethod(code: string, region: string, tx: Tx = this.prisma): Promise<ShippingMethod> {
    const m = await tx.shippingMethod.findUnique({ where: { code } });
    if (!m || !m.active) throw Errors.badRequest('SHIPPING_INVALID', 'Choose a delivery option.');
    if (!this.availableIn(m, region)) throw Errors.badRequest('SHIPPING_UNAVAILABLE', `${m.label} isn’t available in ${region}.`);
    return m;
  }

  shippingCost(m: ShippingMethod, afterDiscountMinor: number): number {
    return m.freeOverMinor !== null && afterDiscountMinor >= m.freeOverMinor ? 0 : m.priceMinor;
  }

  /**
   * Full quote. A promo that no longer qualifies is dropped (with a note)
   * rather than failing, so the shopper sees the true total.
   */
  async quote(input: { lines: PricedLine[]; promoCode?: string | null; userId: string; method?: ShippingMethod | null }, tx: Tx = this.prisma): Promise<Totals> {
    const subtotalMinor = this.subtotal(input.lines);
    let promotion: Promotion | null = null;
    let promoNote: string | undefined;
    if (input.promoCode) {
      try {
        promotion = await this.validatePromotion(input.promoCode, input.userId, subtotalMinor, tx);
      } catch (err) {
        promoNote = (err as Error).message;
      }
    }
    const discountMinor = this.discount(promotion, subtotalMinor);
    const shippingMinor = input.method ? this.shippingCost(input.method, subtotalMinor - discountMinor) : 0;
    return { subtotalMinor, discountMinor, shippingMinor, totalMinor: subtotalMinor - discountMinor + shippingMinor, promotion, promoNote };
  }

  toShippingDto(m: ShippingMethod) {
    return {
      id: m.code,
      label: m.label,
      detail: m.detail,
      price: fromMinor(m.priceMinor),
      days: [m.minDays, m.maxDays] as [number, number],
      freeOver: m.freeOverMinor !== null ? fromMinor(m.freeOverMinor) : undefined,
      regions: m.regions,
    };
  }

  private availableIn(m: ShippingMethod, region: string): boolean {
    return !m.regions.length || m.regions.includes(region);
  }
}

/** Adds business days (Mon–Sat; no Sunday deliveries). */
export function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0) added++;
  }
  return d;
}
