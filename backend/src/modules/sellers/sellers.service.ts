import { Injectable } from '@nestjs/common';
import { Prisma, SellerProfile } from '@prisma/client';
import { Errors } from '../../common/errors';
import { fromMinor } from '../../common/money';
import { PrismaService } from '../../prisma/prisma.service';
import { productInclude, toProductDto } from '../catalog/product.mapper';

const toSellerDto = (s: SellerProfile & { user: { name: string } }, activeListings?: number) => ({
  id: s.id,
  name: s.name,
  owner: s.user.name,
  avatar: s.avatarUrl ?? '',
  banner: s.bannerUrl ?? '',
  location: s.location,
  bio: s.bio,
  specialty: s.specialty,
  focus: s.focus,
  rating: Math.round(s.ratingAvg * 10) / 10,
  ratingCount: s.ratingCount,
  sales: s.salesCount,
  joined: s.joinedAt.getFullYear(),
  responseTime: s.responseTime,
  verified: s.verified,
  activeListings,
});

export type SellerDto = ReturnType<typeof toSellerDto>;

@Injectable()
export class SellersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Public shop directory: only shops whose owner account is active. */
  async list() {
    const shops = await this.prisma.sellerProfile.findMany({
      where: { user: { status: 'active' } },
      include: { user: { select: { name: true } }, _count: { select: { products: { where: { status: 'active', totalStock: { gt: 0 } } } } } },
      orderBy: [{ verified: 'desc' }, { salesCount: 'desc' }, { name: 'asc' }],
    });
    return shops.map((s) => toSellerDto(s, s._count.products));
  }

  async get(id: string) {
    const s = await this.prisma.sellerProfile.findFirst({
      where: { id, user: { status: 'active' } },
      include: { user: { select: { name: true } }, _count: { select: { products: { where: { status: 'active', totalStock: { gt: 0 } } } } } },
    });
    if (!s) throw Errors.notFound('Shop');
    return toSellerDto(s, s._count.products);
  }

  async updateMine(sellerId: string, patch: { name?: string; bio?: string; location?: string; specialty?: string; responseTime?: string }) {
    await this.prisma.sellerProfile.update({ where: { id: sellerId }, data: patch });
    return this.get(sellerId);
  }

  /**
   * Everything Seller Hub's overview needs, computed in the database and
   * scoped to this shop: only its own order lines count toward revenue.
   */
  async dashboard(sellerId: string, unreadMessages: number) {
    const since = new Date(Date.now() - 30 * 86_400_000);
    const liveOrder: Prisma.OrderWhereInput = { confirmedAt: { not: null }, status: { not: 'cancelled' } };
    const [revenue, revenue30, shipments, listingStats, lowStock, daily, top, recent] = await Promise.all([
      this.prisma.orderItem.aggregate({ where: { sellerId, order: liveOrder }, _sum: { lineTotalMinor: true, quantity: true } }),
      this.prisma.orderItem.aggregate({ where: { sellerId, order: { ...liveOrder, confirmedAt: { gte: since } } }, _sum: { lineTotalMinor: true, quantity: true } }),
      this.prisma.shipment.groupBy({ by: ['status'], where: { sellerId, order: { confirmedAt: { not: null } } }, _count: true }),
      this.prisma.$queryRaw<{ active: number; paused: number; soldOut: number; draft: number }[]>(Prisma.sql`
        SELECT COUNT(*) FILTER (WHERE status = 'active' AND "totalStock" > 0)::int AS active,
               COUNT(*) FILTER (WHERE status = 'paused')::int AS paused,
               COUNT(*) FILTER (WHERE status IN ('active', 'paused') AND "totalStock" = 0)::int AS "soldOut",
               COUNT(*) FILTER (WHERE status = 'draft')::int AS draft
        FROM "Product" WHERE "sellerId" = ${sellerId}`),
      this.prisma.product.count({ where: { sellerId, status: { in: ['active', 'paused'] }, totalStock: { gt: 0, lte: 2 } } }),
      this.prisma.$queryRaw<{ day: Date; revenue: number; units: number }[]>(Prisma.sql`
        SELECT date_trunc('day', o."confirmedAt") AS day, SUM(i."lineTotalMinor")::int AS revenue, SUM(i.quantity)::int AS units
        FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId"
        WHERE i."sellerId" = ${sellerId} AND o."confirmedAt" >= ${since} AND o.status <> 'cancelled'
        GROUP BY 1 ORDER BY 1`),
      this.prisma.orderItem.groupBy({ by: ['productId', 'title'], where: { sellerId, order: liveOrder }, _sum: { quantity: true, lineTotalMinor: true }, orderBy: { _sum: { quantity: 'desc' } }, take: 5 }),
      this.prisma.orderItem.findMany({ where: { sellerId, order: { confirmedAt: { not: null } } }, distinct: ['orderId'], orderBy: { order: { createdAt: 'desc' } }, take: 5, include: { order: { select: { number: true, createdAt: true } }, shipment: { select: { status: true } } } }),
    ]);
    const counts = Object.fromEntries(shipments.map((s) => [s.status, s._count]));
    const shop = await this.prisma.sellerProfile.findUniqueOrThrow({ where: { id: sellerId } });
    return {
      revenue: fromMinor(revenue._sum.lineTotalMinor ?? 0),
      unitsSold: revenue._sum.quantity ?? 0,
      last30Days: { revenue: fromMinor(revenue30._sum.lineTotalMinor ?? 0), units: revenue30._sum.quantity ?? 0 },
      orders: {
        toDispatch: counts.processing ?? 0,
        inTransit: (counts.shipped ?? 0) + (counts.out_for_delivery ?? 0),
        delivered: counts.delivered ?? 0,
        cancelled: counts.cancelled ?? 0,
      },
      listings: { ...listingStats[0], lowStock },
      rating: { average: Math.round(shop.ratingAvg * 10) / 10, count: shop.ratingCount },
      unreadMessages,
      salesByDay: daily.map((d) => ({ day: d.day.toISOString().slice(0, 10), revenue: fromMinor(d.revenue), units: d.units })),
      topProducts: top.map((t) => ({ productId: t.productId, title: t.title, units: t._sum.quantity ?? 0, revenue: fromMinor(t._sum.lineTotalMinor ?? 0) })),
      recentOrders: recent.map((r) => ({ id: r.order.number, createdAt: r.order.createdAt.toISOString(), image: r.imageUrl, title: r.title, status: r.shipment.status.replace(/_/g, '-') })),
    };
  }

  async recentReviews(sellerId: string) {
    const rows = await this.prisma.review.findMany({ where: { product: { sellerId }, status: 'published' }, orderBy: { createdAt: 'desc' }, take: 10, include: { product: { include: productInclude } } });
    return rows.map((r) => ({ id: r.id, rating: r.rating, title: r.title, body: r.body, author: r.authorName, createdAt: r.createdAt.toISOString(), product: toProductDto(r.product) }));
  }
}
