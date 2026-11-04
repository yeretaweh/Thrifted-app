import { Injectable } from '@nestjs/common';
import { Errors } from '../../common/errors';
import { fromMinor } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { productInclude, toProductDto } from '../catalog/product.mapper';
import { PricingService } from '../pricing/pricing.service';

const MAX_LINES = 50;

export interface CartLineInput {
  productId: string;
  size: string;
  color: string;
  qty: number;
}

@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  private async cartId(userId: string): Promise<string> {
    const cart = await this.prisma.cart.upsert({ where: { userId }, create: { userId }, update: {}, select: { id: true } });
    return cart.id;
  }

  /** The bag with live prices and availability; lines whose stock dropped are flagged, not silently changed. */
  async get(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: { items: { orderBy: { addedAt: 'asc' }, include: { product: { include: productInclude }, variant: true } } },
    });
    const items = cart?.items ?? [];
    const lines = items.map((i) => {
      const live = i.product.status === 'active';
      const available = live ? i.variant.stock : 0;
      return {
        id: i.id,
        key: i.id,
        productId: i.productId,
        size: i.variant.label,
        color: i.color,
        qty: i.quantity,
        available,
        unitPrice: fromMinor(i.product.priceMinor),
        lineTotal: fromMinor(i.product.priceMinor * i.quantity),
        problem: !live ? 'unavailable' : i.quantity > available ? (available ? 'insufficient-stock' : 'sold-out') : undefined,
        product: toProductDto(i.product),
        _price: i.product.priceMinor,
        _compareAt: i.product.compareAtMinor,
      };
    });
    // Quantities of the same option in different colours share one stock pool.
    const perVariant = new Map<string, number>();
    for (const i of items) perVariant.set(i.variantId, (perVariant.get(i.variantId) ?? 0) + i.quantity);
    items.forEach((i, idx) => {
      if (!lines[idx].problem && (perVariant.get(i.variantId) ?? 0) > lines[idx].available) lines[idx].problem = 'insufficient-stock';
    });

    const totals = await this.pricing.quote({ lines: lines.map((l) => ({ unitPriceMinor: l._price, quantity: l.qty })), promoCode: cart?.promoCode, userId });
    const savingsMinor = lines.reduce((s, l) => s + ((l._compareAt ?? l._price) - l._price) * l.qty, 0);
    return {
      items: lines.map(({ _price, _compareAt, ...l }) => l),
      count: lines.reduce((s, l) => s + l.qty, 0),
      promoCode: totals.promotion?.code ?? cart?.promoCode ?? null,
      promo: totals.promotion ? { code: totals.promotion.code, description: totals.promotion.description, active: true } : cart?.promoCode ? { code: cart.promoCode, description: totals.promoNote ?? '', active: false } : null,
      subtotal: fromMinor(totals.subtotalMinor),
      discount: fromMinor(totals.discountMinor),
      savings: fromMinor(savingsMinor),
      problems: lines.filter((l) => l.problem).length,
    };
  }

  async add(userId: string, input: CartLineInput) {
    const cartId = await this.cartId(userId);
    const { variant, product } = await this.resolve(input);
    const inBag = await this.prisma.cartItem.aggregate({ where: { cartId, variantId: variant.id }, _sum: { quantity: true } });
    const already = inBag._sum.quantity ?? 0;
    if (variant.stock === 0) throw Errors.unprocessable('OUT_OF_STOCK', `${product.optionLabel} ${variant.label} is sold out.`);
    if (already + input.qty > variant.stock) {
      throw Errors.unprocessable(
        'INSUFFICIENT_STOCK',
        variant.stock === 1 ? 'This is a one-of-a-kind item and it is already in your bag.' : `Only ${variant.stock} available in ${variant.label} — you already have ${already} in your bag.`,
      );
    }
    const lines = await this.prisma.cartItem.count({ where: { cartId } });
    const existing = await this.prisma.cartItem.findUnique({ where: { cartId_variantId_color: { cartId, variantId: variant.id, color: input.color } } });
    if (!existing && lines >= MAX_LINES) throw Errors.unprocessable('CART_FULL', `Your bag can hold up to ${MAX_LINES} different items.`);
    await this.prisma.cartItem.upsert({
      where: { cartId_variantId_color: { cartId, variantId: variant.id, color: input.color } },
      create: { cartId, productId: product.id, variantId: variant.id, color: input.color, quantity: input.qty },
      update: { quantity: { increment: input.qty } },
    });
    return this.get(userId);
  }

  /** Clamps to what's available (minus other colours of the same option already in the bag). */
  async setQty(userId: string, itemId: string, qty: number) {
    const item = await this.ownItem(userId, itemId);
    const others = await this.prisma.cartItem.aggregate({ where: { cartId: item.cartId, variantId: item.variantId, NOT: { id: itemId } }, _sum: { quantity: true } });
    const max = Math.max(1, item.variant.stock - (others._sum.quantity ?? 0));
    await this.prisma.cartItem.update({ where: { id: itemId }, data: { quantity: Math.max(1, Math.min(qty, max)) } });
    return this.get(userId);
  }

  async remove(userId: string, itemId: string) {
    await this.ownItem(userId, itemId);
    await this.prisma.cartItem.delete({ where: { id: itemId } });
    return this.get(userId);
  }

  /** Trim every line to what can actually be bought and drop the rest. */
  async fix(userId: string) {
    const cart = await this.prisma.cart.findUnique({ where: { userId }, include: { items: { include: { variant: true, product: true }, orderBy: { addedAt: 'asc' } } } });
    if (!cart) return this.get(userId);
    const left = new Map<string, number>();
    await this.prisma.$transaction(async (tx) => {
      for (const i of cart.items) {
        const pool = left.get(i.variantId) ?? (i.product.status === 'active' ? i.variant.stock : 0);
        const qty = Math.min(i.quantity, pool);
        left.set(i.variantId, pool - qty);
        if (qty <= 0) await tx.cartItem.delete({ where: { id: i.id } });
        else if (qty !== i.quantity) await tx.cartItem.update({ where: { id: i.id }, data: { quantity: qty } });
      }
    });
    return this.get(userId);
  }

  /** Merges a guest's device bag after sign-in. Invalid or sold-out lines are skipped, quantities clamped. */
  async merge(userId: string, lines: CartLineInput[]) {
    let skipped = 0;
    for (const line of lines.slice(0, MAX_LINES)) {
      try {
        const { variant } = await this.resolve(line);
        const cartId = await this.cartId(userId);
        const inBag = await this.prisma.cartItem.aggregate({ where: { cartId, variantId: variant.id }, _sum: { quantity: true } });
        const room = variant.stock - (inBag._sum.quantity ?? 0);
        if (room <= 0) {
          skipped++;
          continue;
        }
        await this.add(userId, { ...line, qty: Math.min(line.qty, room) });
      } catch {
        skipped++;
      }
    }
    return { ...(await this.get(userId)), skipped };
  }

  async applyPromo(userId: string, code: string) {
    const cart = await this.get(userId);
    const promo = await this.pricing.validatePromotion(code, userId, Math.round(cart.subtotal * 100));
    await this.prisma.cart.update({ where: { userId }, data: { promoCode: promo.code } });
    return this.get(userId);
  }

  async clearPromo(userId: string) {
    await this.prisma.cart.updateMany({ where: { userId }, data: { promoCode: null } });
    return this.get(userId);
  }

  async clear(userId: string) {
    await this.prisma.cart.updateMany({ where: { userId }, data: { promoCode: null } });
    await this.prisma.cartItem.deleteMany({ where: { cart: { userId } } });
    return this.get(userId);
  }

  private async resolve(input: CartLineInput) {
    const product = await this.prisma.product.findUnique({ where: { id: input.productId }, include: { variants: true, colors: true, seller: { include: { user: { select: { status: true } } } } } });
    if (!product || product.status !== 'active' || product.seller.user.status !== 'active') throw Errors.notFound('Product');
    const variant = product.variants.find((v) => v.label === input.size);
    if (!variant) throw Errors.badRequest('SIZE_INVALID', `${product.optionLabel} ${input.size} isn’t offered for this item.`);
    if (!product.colors.some((c) => c.name === input.color)) throw Errors.badRequest('COLOR_INVALID', `This item doesn’t come in ${input.color}.`);
    return { product, variant };
  }

  private async ownItem(userId: string, itemId: string) {
    const item = await this.prisma.cartItem.findFirst({ where: { id: itemId, cart: { userId } }, include: { variant: true } });
    if (!item) throw Errors.notFound('Bag item');
    return item;
  }
}
