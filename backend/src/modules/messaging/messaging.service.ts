import { Injectable } from '@nestjs/common';
import { Conversation, Message, Prisma } from '@prisma/client';
import { AuthUser } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

type Side = 'buyer' | 'seller';
type Thread = Conversation & { buyer: { name: string }; seller: { name: string; userId: string; avatarUrl: string | null; location: string } };

const threadInclude = { buyer: { select: { name: true } }, seller: { select: { name: true, userId: true, avatarUrl: true, location: true } } } satisfies Prisma.ConversationInclude;

const toMessageDto = (m: Message) => ({ id: m.id, from: m.senderRole === 'seller' ? ('seller' as const) : ('buyer' as const), body: m.body, at: m.createdAt.toISOString() });

/**
 * Buyer ↔ shop conversations, optionally about a product. Every read and
 * write is scoped to the two participants: a buyer by their user id, a
 * seller by their shop id. Anyone else gets a 404.
 */
@Injectable()
export class MessagingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly realtime: RealtimeGateway,
  ) {}

  async list(user: AuthUser) {
    const rows = await this.prisma.conversation.findMany({
      where: this.mineWhere(user),
      include: { ...threadInclude, messages: { orderBy: { createdAt: 'desc' }, take: 1 } },
      orderBy: { lastMessageAt: 'desc' },
      take: 200,
    });
    return Promise.all(rows.map(async (c) => ({ ...this.toThreadDto(c, user), messages: c.messages.map(toMessageDto), unreadCount: await this.unreadIn(c, user) })));
  }

  async unreadCount(user: AuthUser): Promise<number> {
    const side = this.side(user);
    const [row] = await this.prisma.$queryRaw<{ n: number }[]>(
      side === 'buyer'
        ? Prisma.sql`SELECT COUNT(*)::int AS n FROM "Conversation" c WHERE c."buyerId" = ${user.id}::uuid AND EXISTS (SELECT 1 FROM "Message" m WHERE m."conversationId" = c.id AND m."senderRole" <> 'buyer' AND (c."buyerLastReadAt" IS NULL OR m."createdAt" > c."buyerLastReadAt"))`
        : Prisma.sql`SELECT COUNT(*)::int AS n FROM "Conversation" c WHERE c."sellerId" = ${user.sellerId} AND EXISTS (SELECT 1 FROM "Message" m WHERE m."conversationId" = c.id AND m."senderRole" = 'buyer' AND (c."sellerLastReadAt" IS NULL OR m."createdAt" > c."sellerLastReadAt"))`,
    );
    return row?.n ?? 0;
  }

  async get(user: AuthUser, id: string, opts: { before?: Date; limit?: number } = {}) {
    const c = await this.own(user, id);
    const limit = Math.min(opts.limit ?? 100, 200);
    const messages = await this.prisma.message.findMany({
      where: { conversationId: id, ...(opts.before ? { createdAt: { lt: opts.before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit + 1,
    });
    const hasMore = messages.length > limit;
    return { ...this.toThreadDto(c, user), messages: messages.slice(0, limit).reverse().map(toMessageDto), hasMore, unreadCount: await this.unreadIn(c, user) };
  }

  /** A buyer's existing thread with a shop about a product (or general), if any. */
  async find(user: AuthUser, sellerId: string, productId?: string) {
    const c = await this.prisma.conversation.findUnique({ where: { threadKey: threadKey(user.id, sellerId, productId) }, include: threadInclude });
    return c ? this.toThreadDto(c, user) : null;
  }

  /** Buyers start (or continue) a thread with a shop. One thread per buyer, shop and product. */
  async start(user: AuthUser, input: { sellerId: string; productId?: string; subject?: string; body: string }) {
    if (user.role !== 'buyer') throw Errors.forbidden('Sign in with a buyer account to message sellers.', 'ROLE_FORBIDDEN');
    const shop = await this.prisma.sellerProfile.findFirst({ where: { id: input.sellerId, user: { status: 'active' } } });
    if (!shop) throw Errors.notFound('Shop');
    let subject = input.subject?.trim() || `Question for ${shop.name}`;
    if (input.productId) {
      const p = await this.prisma.product.findUnique({ where: { id: input.productId }, select: { sellerId: true, title: true, brand: true } });
      if (!p || p.sellerId !== shop.id) throw Errors.badRequest('PRODUCT_INVALID', 'That item isn’t sold by this shop.');
      subject = input.subject?.trim() || `${p.brand} ${p.title}`;
    }
    const key = threadKey(user.id, shop.id, input.productId);
    const c = await this.prisma.conversation.upsert({
      where: { threadKey: key },
      create: { threadKey: key, buyerId: user.id, sellerId: shop.id, productId: input.productId, subject: subject.slice(0, 160) },
      update: {},
    });
    await this.send(user, c.id, input.body);
    return this.get(user, c.id);
  }

  async send(user: AuthUser, id: string, text: string) {
    const c = await this.own(user, id);
    const body = text.trim();
    if (!body) throw Errors.badRequest('MESSAGE_EMPTY', 'Write a message first.');
    const side = this.side(user);
    const now = new Date();
    const [message] = await this.prisma.$transaction([
      this.prisma.message.create({ data: { conversationId: id, senderId: user.id, senderRole: side, body: body.slice(0, 2000), createdAt: now } }),
      this.prisma.conversation.update({ where: { id }, data: { lastMessageAt: now, ...(side === 'buyer' ? { buyerLastReadAt: now } : { sellerLastReadAt: now }) } }),
    ]);
    const dto = toMessageDto(message);
    const otherUserId = side === 'buyer' ? c.seller.userId : c.buyerId;
    const payload = { conversationId: id, message: dto };
    this.realtime.emitToUser(otherUserId, 'message:new', payload);
    this.realtime.emitToUser(user.id, 'message:new', payload); // the sender's other tabs
    const preview = body.length > 90 ? `${body.slice(0, 87)}…` : body;
    await this.notifications.notify(otherUserId, {
      type: 'message',
      title: side === 'buyer' ? `New message from ${c.buyer.name}` : `${c.seller.name} replied`,
      body: preview,
      link: side === 'buyer' ? `/seller-hub/messages/${id}` : `/account/messages/${id}`,
    });
    return dto;
  }

  async markRead(user: AuthUser, id: string) {
    const c = await this.own(user, id);
    const side = this.side(user);
    const now = new Date();
    await this.prisma.conversation.update({ where: { id }, data: side === 'buyer' ? { buyerLastReadAt: now } : { sellerLastReadAt: now } });
    this.realtime.emitToUser(side === 'buyer' ? c.seller.userId : c.buyerId, 'conversation:read', { conversationId: id, side, at: now.toISOString() });
    this.realtime.emitToUser(user.id, 'conversation:read', { conversationId: id, side, at: now.toISOString() });
    return { conversationId: id, readAt: now.toISOString() };
  }

  // ── Internals ───────────────────────────────────────────────

  private side(user: AuthUser): Side {
    if (user.role === 'seller' && user.sellerId) return 'seller';
    if (user.role === 'buyer') return 'buyer';
    throw Errors.forbidden('Messaging is for buyers and sellers.', 'ROLE_FORBIDDEN');
  }

  private mineWhere(user: AuthUser): Prisma.ConversationWhereInput {
    return this.side(user) === 'seller' ? { sellerId: user.sellerId! } : { buyerId: user.id };
  }

  private async own(user: AuthUser, id: string): Promise<Thread> {
    const c = await this.prisma.conversation.findFirst({ where: { id, ...this.mineWhere(user) }, include: threadInclude });
    if (!c) throw Errors.notFound('Conversation');
    return c;
  }

  private async unreadIn(c: Conversation, user: AuthUser): Promise<number> {
    const side = this.side(user);
    const readAt = side === 'buyer' ? c.buyerLastReadAt : c.sellerLastReadAt;
    return this.prisma.message.count({ where: { conversationId: c.id, senderRole: side === 'buyer' ? { not: 'buyer' } : 'buyer', ...(readAt ? { createdAt: { gt: readAt } } : {}) } });
  }

  private toThreadDto(c: Thread, _user: AuthUser) {
    return {
      id: c.id,
      buyerId: c.buyerId,
      buyerName: c.buyer.name,
      sellerId: c.sellerId,
      sellerName: c.seller.name,
      sellerAvatar: c.seller.avatarUrl ?? undefined,
      sellerLocation: c.seller.location,
      productId: c.productId ?? undefined,
      subject: c.subject,
      lastMessageAt: c.lastMessageAt.toISOString(),
      buyerReadAt: c.buyerLastReadAt?.toISOString() ?? '',
      sellerReadAt: c.sellerLastReadAt?.toISOString() ?? '',
    };
  }
}

const threadKey = (buyerId: string, sellerId: string, productId?: string) => `${buyerId}:${sellerId}:${productId ?? '-'}`;
