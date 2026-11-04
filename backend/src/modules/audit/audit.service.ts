import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService, Tx } from '../../prisma/prisma.service';

/** Append-only record of privileged actions (admin moderation, refunds, role changes). */
@Injectable()
export class AuditService {
  private readonly logger = new Logger('Audit');
  constructor(private readonly prisma: PrismaService) {}

  async record(
    entry: { actorId: string | null; action: string; entityType: string; entityId: string; metadata?: Prisma.InputJsonValue; ip?: string },
    tx: Tx = this.prisma,
  ): Promise<void> {
    await tx.auditLog.create({ data: { ...entry, metadata: entry.metadata ?? {} } });
    this.logger.log({ ...entry }, entry.action);
  }
}
