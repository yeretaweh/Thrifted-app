import { Inject, Injectable } from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { orderNumber } from '../../common/ids';
import { formatCedis, fromMinor, toMinor } from '../../common/money';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { addBusinessDays, PricingService } from '../pricing/pricing.service';
import { AddressDto } from '../users/dto/users.dto';
import { CheckoutDto, QuoteDto } from './dto/checkout.dto';
import { reserveStock } from './inventory';
import { orderInclude, toBuyerOrderDto } from './order.mapper';

@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly payments: PaymentsService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  /** Order summary for the checkout page, computed from the server-side bag. */
  async quote(user: AuthUser, dto: QuoteDto) {
    const cart = await this.loadCart(user.id);
    const method = await this.pricing.shippingMethod(dto.shippingMethod, dto.region);
    const totals = await this.pricing.quote({ lines: cart.lines, promoCode: cart.promoCode, userId: user.id, method });
    const now = new Date();
    return {
      subtotal: fromMinor(totals.subtotalMinor),
      discount: fromMinor(totals.discountMinor),
      shipping: fromMinor(totals.shippingMinor),
      total: fromMinor(totals.totalMinor),
      promo: totals.promotion?.code,
      promoNote: totals.promoNote,
      etaFrom: addBusinessDays(now, method.minDays).toISOString(),
      etaTo: addBusinessDays(now, method.maxDays).toISOString(),
    };
  }

  /**
   * Places an order from the buyer's bag in a single transaction:
   * lock the bag → re-read live prices → atomically decrement stock → price
   * the order (subtotal, promo, delivery) → create order, lines, per-seller
   * shipments, promo redemption and payment record → empty the bag.
   * Anything failing rolls the whole thing back. Online payment is then
   * initialised outside the transaction (network call).
   */
  async placeOrder(user: AuthUser, dto: CheckoutDto) {
    if (user.role !== 'buyer') throw Errors.forbidden('Seller accounts can’t place orders. Sign in with a buyer account.', 'ROLE_FORBIDDEN');
    if (this.env.REQUIRE_EMAIL_VERIFICATION && !user.emailVerified) throw Errors.forbidden('Please verify your email address before placing an order.', 'EMAIL_NOT_VERIFIED');

    const existing = await this.prisma.order.findUnique({ where: { buyerId_idempotencyKey: { buyerId: user.id, idempotencyKey: dto.idempotencyKey } }, include: orderInclude });
    if (existing) return this.result(existing, user, false);

    const address = await this.resolveAddress(user.id, dto);
    const method = await this.pricing.shippingMethod(dto.shippingMethod, address.region);
    const paymentMethod = dto.paymentMethod as PaymentMethod;

    let orderId: string;
    try {
      orderId = await this.prisma.$transaction(
        async (tx) => {
          // Serialise checkouts of the same bag (double-click, two tabs).
          await tx.$queryRaw(Prisma.sql`SELECT id FROM "Cart" WHERE "userId" = ${user.id}::uuid FOR UPDATE`);
          const cart = await tx.cart.findUnique({
            where: { userId: user.id },
            include: { items: { include: { variant: true, product: { include: { images: { orderBy: { position: 'asc' }, take: 1 }, colors: true, seller: { include: { user: { select: { status: true } } } } } } } } },
          });
          if (!cart?.items.length) throw Errors.unprocessable('CART_EMPTY', 'Your bag is empty.');
          for (const i of cart.items) {
            if (i.product.status !== 'active' || i.product.seller.user.status !== 'active') {
              throw Errors.unprocessable('ITEM_UNAVAILABLE', `${i.product.brand} ${i.product.title} is no longer available. Please remove it from your bag.`);
            }
          }

          await reserveStock(tx, cart.items.map((i) => ({ variantId: i.variantId, productId: i.productId, quantity: i.quantity, label: i.variant.label, title: i.product.title })));

          const lines = cart.items.map((i) => ({ unitPriceMinor: i.product.priceMinor, quantity: i.quantity }));
          const totals = await this.pricing.quote({ lines, promoCode: cart.promoCode, userId: user.id, method }, tx);
          if (dto.expectedTotal !== undefined && toMinor(dto.expectedTotal) !== totals.totalMinor) {
            throw Errors.conflict('PRICE_CHANGED', `Your total has changed to ${formatCedis(totals.totalMinor)}. Please review your order.`);
          }

          const now = new Date();
          const online = paymentMethod !== 'cod';
          const order = await tx.order.create({
            data: {
              number: orderNumber(now),
              buyerId: user.id,
              status: online ? 'pending_payment' : 'confirmed',
              paymentStatus: 'pending',
              paymentMethod,
              subtotalMinor: totals.subtotalMinor,
              discountMinor: totals.discountMinor,
              shippingMinor: totals.shippingMinor,
              totalMinor: totals.totalMinor,
              promoCode: totals.discountMinor ? totals.promotion!.code : null,
              shippingMethodCode: method.code,
              shippingLabel: method.label,
              etaFrom: addBusinessDays(now, method.minDays),
              etaTo: addBusinessDays(now, method.maxDays),
              contactEmail: user.email,
              shipFullName: address.fullName,
              shipPhone: address.phone,
              shipRegion: address.region,
              shipCity: address.city,
              shipStreet: address.street,
              shipGps: address.gps ?? null,
              reservationExpiresAt: online ? new Date(now.getTime() + this.env.PAYMENT_RESERVATION_MINUTES * 60_000) : null,
              confirmedAt: online ? null : now,
              idempotencyKey: dto.idempotencyKey,
            },
          });

          const sellerIds = [...new Set(cart.items.map((i) => i.product.sellerId))];
          for (const sellerId of sellerIds) {
            const shipment = await tx.shipment.create({
              data: { orderId: order.id, sellerId, events: { create: { status: 'processing', note: 'Order received — the seller is preparing your items.' } } },
            });
            await tx.orderItem.createMany({
              data: cart.items
                .filter((i) => i.product.sellerId === sellerId)
                .map((i) => ({
                  orderId: order.id,
                  shipmentId: shipment.id,
                  productId: i.productId,
                  variantId: i.variantId,
                  sellerId,
                  title: i.product.title,
                  brand: i.product.brand,
                  imageUrl: i.product.images[0]?.thumbUrl ?? '',
                  optionLabel: i.product.optionLabel,
                  variantLabel: i.variant.label,
                  color: i.color,
                  quantity: i.quantity,
                  unitPriceMinor: i.product.priceMinor,
                  lineTotalMinor: i.product.priceMinor * i.quantity,
                })),
            });
          }

          if (totals.discountMinor && totals.promotion) {
            const p = totals.promotion;
            // Conditional increment: the redemption cap holds even under concurrent checkouts.
            const claimed = await tx.promotion.updateMany({
              where: { id: p.id, ...(p.maxRedemptions !== null ? { redemptionCount: { lt: p.maxRedemptions } } : {}) },
              data: { redemptionCount: { increment: 1 } },
            });
            if (!claimed.count) throw Errors.conflict('PROMO_EXHAUSTED', 'That promo code has just been fully redeemed. Remove it to continue.');
            await tx.promotionRedemption.create({ data: { promotionId: p.id, userId: user.id, orderId: order.id, discountMinor: totals.discountMinor } });
          }

          if (!online && order.totalMinor > 0) {
            // Cash is collected by the courier; this row is settled when the last shipment is delivered.
            await tx.payment.create({ data: { orderId: order.id, provider: 'cod', reference: `${order.number}-COD`, amountMinor: order.totalMinor, currency: order.currency, channel: 'cash' } });
          }

          if (!dto.addressId && dto.saveAddress) {
            const count = await tx.address.count({ where: { userId: user.id } });
            if (count < 10) await tx.address.create({ data: { ...address, userId: user.id, label: count ? 'Saved address' : 'Home', isDefault: count === 0 } });
          }

          await tx.cartItem.deleteMany({ where: { cartId: cart.id } });
          await tx.cart.update({ where: { id: cart.id }, data: { promoCode: null } });
          return order.id;
        },
        { timeout: 20_000, maxWait: 10_000 },
      );
    } catch (err) {
      // Two submissions with the same key raced: return the one that won.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const raced = await this.prisma.order.findUnique({ where: { buyerId_idempotencyKey: { buyerId: user.id, idempotencyKey: dto.idempotencyKey } }, include: orderInclude });
        if (raced) return this.result(raced, user, false);
      }
      throw err;
    }

    const order = await this.prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: orderInclude });
    if (order.paymentMethod === 'cod') await this.payments.announceConfirmed(order.id);
    return this.result(order, user, true);
  }

  private async result(order: Parameters<typeof toBuyerOrderDto>[0], user: AuthUser, fresh: boolean) {
    let payment: { reference: string; authorizationUrl: string; provider: string } | undefined;
    let paymentError: string | undefined;
    if (order.status === 'pending_payment') {
      const open = fresh ? undefined : order.payments.find((p) => p.status === 'pending' && p.authorizationUrl);
      if (open) payment = { reference: open.reference, authorizationUrl: open.authorizationUrl!, provider: open.provider };
      else {
        try {
          payment = await this.payments.initialize(order.id, user.email);
        } catch (err) {
          // The order exists and stock is held; the buyer can retry payment from the order page.
          paymentError = (err as Error).message;
        }
      }
    }
    const latest = await this.prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    return { order: toBuyerOrderDto(latest), payment, paymentError };
  }

  private async loadCart(userId: string) {
    const cart = await this.prisma.cart.findUnique({ where: { userId }, include: { items: { include: { product: true } } } });
    if (!cart?.items.length) throw Errors.unprocessable('CART_EMPTY', 'Your bag is empty.');
    return { promoCode: cart.promoCode, lines: cart.items.map((i) => ({ unitPriceMinor: i.product.priceMinor, quantity: i.quantity })) };
  }

  private async resolveAddress(userId: string, dto: CheckoutDto): Promise<Omit<AddressDto, 'label' | 'isDefault'>> {
    if (dto.addressId) {
      const a = await this.prisma.address.findFirst({ where: { id: dto.addressId, userId } });
      if (!a) throw Errors.notFound('Address');
      return { fullName: a.fullName, phone: a.phone, region: a.region, city: a.city, street: a.street, gps: a.gps ?? undefined };
    }
    if (!dto.address) throw Errors.badRequest('ADDRESS_REQUIRED', 'Add a delivery address.');
    const { label: _l, isDefault: _d, ...rest } = dto.address;
    return rest;
  }
}
