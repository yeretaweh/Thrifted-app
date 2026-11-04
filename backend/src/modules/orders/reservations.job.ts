import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ENV } from '../../config/config.module';
import type { Env } from '../../config/env';
import { PrismaService } from '../../prisma/prisma.service';
import { PaymentsService } from '../payments/payments.service';
import { OrderLifecycleService } from './order-lifecycle.service';

/**
 * Every minute: unpaid online orders past their reservation are checked with
 * the provider one last time (in case a webhook was missed), then cancelled
 * and their stock returned to sale.
 */
@Injectable()
export class ReservationsJob {
  private readonly logger = new Logger(ReservationsJob.name);
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
    private readonly lifecycle: OrderLifecycleService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async tick(): Promise<void> {
    if (this.env.NODE_ENV === 'test' || this.running) return;
    this.running = true;
    try {
      await this.sweep();
    } catch (err) {
      this.logger.error({ err }, 'Reservation sweep failed');
    } finally {
      this.running = false;
    }
  }

  async sweep(now = new Date()): Promise<number> {
    const expired = await this.prisma.order.findMany({
      where: { status: 'pending_payment', reservationExpiresAt: { lt: now } },
      include: { payments: { where: { status: 'pending' } } },
      take: 100,
    });
    let cancelled = 0;
    for (const o of expired) {
      for (const p of o.payments) await this.payments.reconcile(p);
      const after = await this.prisma.order.findUniqueOrThrow({ where: { id: o.id }, select: { status: true } });
      if (after.status !== 'pending_payment') continue;
      await this.lifecycle.cancel(o.id, { kind: 'system' }, 'Payment was not completed in time, so the items were released.');
      cancelled++;
    }
    if (cancelled) this.logger.log({ cancelled }, 'Released expired reservations');
    return cancelled;
  }
}
