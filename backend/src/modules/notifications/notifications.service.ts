import { Injectable } from '@nestjs/common';
import { Notification, NotificationType, User } from '@prisma/client';
import { Page, skipTake } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { MailService } from '../mail/mail.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';

type PrefKey = 'notifyMessages' | 'notifyOrderUpdates' | 'notifyPriceDrops' | 'notifyPromotions';

/** Which preference switches a notification type off. `null` = always delivered (security, moderation). */
const PREF_FOR: Record<NotificationType, PrefKey | null> = {
  message: 'notifyMessages',
  order: 'notifyOrderUpdates',
  payment: 'notifyOrderUpdates',
  shipping: 'notifyOrderUpdates',
  price: 'notifyPriceDrops',
  product: null,
  account: null,
};

export interface NotifyInput {
  type: NotificationType;
  title: string;
  body: string;
  link: string;
  /** Also email the recipient (if they allow email) with this subject. */
  email?: { subject: string; text: string };
}

export const toNotificationDto = (n: Notification) => ({
  id: n.id,
  type: n.type,
  title: n.title,
  body: n.body,
  link: n.link,
  read: !!n.readAt,
  at: n.createdAt.toISOString(),
});

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly realtime: RealtimeGateway,
    private readonly mail: MailService,
  ) {}

  /**
   * Stores an in-app notification, pushes it over the socket and optionally
   * emails it. Call after the surrounding transaction has committed.
   */
  async notify(userId: string, input: NotifyInput): Promise<void> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user || !this.wants(user, input.type)) return;
    const n = await this.prisma.notification.create({
      data: { userId, type: input.type, title: input.title.slice(0, 200), body: input.body.slice(0, 1000), link: input.link },
    });
    this.realtime.emitToUser(userId, 'notification:new', toNotificationDto(n));
    if (input.email && user.channelEmail) {
      await this.mail.send({ to: user.email, subject: input.email.subject, text: `${input.email.text}\n\n${this.mail.link(input.link)}` });
    }
  }

  async notifyMany(userIds: string[], input: NotifyInput): Promise<void> {
    for (const id of new Set(userIds)) await this.notify(id, input);
  }

  async list(userId: string, q: { page: number; limit: number; unread?: boolean }) {
    const where = { userId, ...(q.unread ? { readAt: null } : {}) };
    const [items, total, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, ...skipTake(q) }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return new Page(items.map(toNotificationDto), total, q.page, q.limit, { unread });
  }

  unreadCount(userId: string): Promise<number> {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  /** Scoped by userId, so one user can never touch another's notifications. */
  async markRead(userId: string, id: string): Promise<void> {
    await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
  }

  async markAllRead(userId: string, link?: string): Promise<number> {
    const r = await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(link ? { link } : {}) }, data: { readAt: new Date() } });
    return r.count;
  }

  async clear(userId: string): Promise<void> {
    await this.prisma.notification.deleteMany({ where: { userId } });
  }

  private wants(user: User, type: NotificationType): boolean {
    const key = PREF_FOR[type];
    return key ? user[key] : true;
  }
}
