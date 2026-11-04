import { Prisma } from '@prisma/client';
import { Errors } from '../../common/errors';
import { Tx } from '../../prisma/prisma.service';

export interface StockLine {
  variantId: string;
  productId: string;
  quantity: number;
  label: string;
  title: string;
}

/**
 * Atomically takes stock for every line or fails the whole transaction.
 * Each decrement is conditional (`stock >= qty`), so two shoppers racing for
 * the last unit can't both win; variants are locked in a fixed order to avoid
 * deadlocks between concurrent checkouts.
 */
export async function reserveStock(tx: Tx, lines: StockLine[]): Promise<void> {
  const byVariant = new Map<string, StockLine & { quantity: number }>();
  for (const l of lines) {
    const prev = byVariant.get(l.variantId);
    byVariant.set(l.variantId, prev ? { ...prev, quantity: prev.quantity + l.quantity } : { ...l });
  }
  const sorted = [...byVariant.values()].sort((a, b) => a.variantId.localeCompare(b.variantId));
  const short: { productId: string; size: string; requested: number; available: number }[] = [];
  for (const l of sorted) {
    const r = await tx.productVariant.updateMany({ where: { id: l.variantId, stock: { gte: l.quantity } }, data: { stock: { decrement: l.quantity } } });
    if (r.count === 0) {
      const v = await tx.productVariant.findUnique({ where: { id: l.variantId }, select: { stock: true } });
      short.push({ productId: l.productId, size: l.label, requested: l.quantity, available: v?.stock ?? 0 });
    }
  }
  if (short.length) {
    throw Errors.unprocessable(
      'INSUFFICIENT_STOCK',
      'Some items in your bag are no longer available in the quantity you selected. Please review your bag.',
      short.map((s) => ({ field: `${s.productId}|${s.size}`, message: `Only ${s.available} left (you asked for ${s.requested}).` })),
    );
  }
  await refreshTotals(tx, [...new Set(lines.map((l) => l.productId))]);
}

/** Puts stock back (cancellation, expired reservation). Variants deleted since are skipped. */
export async function releaseStock(tx: Tx, lines: { variantId: string | null; productId: string; quantity: number }[]): Promise<void> {
  const sorted = lines.filter((l) => l.variantId).sort((a, b) => a.variantId!.localeCompare(b.variantId!));
  for (const l of sorted) {
    await tx.productVariant.updateMany({ where: { id: l.variantId! }, data: { stock: { increment: l.quantity } } });
  }
  await refreshTotals(tx, [...new Set(lines.map((l) => l.productId))]);
}

export async function refreshTotals(tx: Tx, productIds: string[]): Promise<void> {
  if (!productIds.length) return;
  await tx.$executeRaw(Prisma.sql`
    UPDATE "Product" p SET "totalStock" = COALESCE((SELECT SUM(v.stock) FROM "ProductVariant" v WHERE v."productId" = p.id), 0)
    WHERE p.id = ANY(${productIds})`);
}

/** Row lock so concurrent payment/cancel/expiry handlers for one order run one at a time. */
export async function lockOrder(tx: Tx, orderId: string): Promise<void> {
  await tx.$queryRaw(Prisma.sql`SELECT id FROM "Order" WHERE id = ${orderId}::uuid FOR UPDATE`);
}
