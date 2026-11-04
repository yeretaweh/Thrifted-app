import { Body, Controller, Get, Injectable, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { ReportTarget } from '@prisma/client';
import { AuthUser, CurrentUser } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { Clean, CleanMultiline } from '../../common/text';
import { PrismaService } from '../../prisma/prisma.service';

const REASONS = ['counterfeit', 'prohibited-item', 'misleading-listing', 'not-received', 'not-as-described', 'harassment', 'spam', 'fraud', 'other'];

class CreateReportDto {
  @ApiProperty({ enum: ['product', 'seller', 'user', 'order', 'message'] }) @IsIn(['product', 'seller', 'user', 'order', 'message']) targetType: ReportTarget;
  @ApiProperty() @Clean() @IsString() @Length(1, 100) targetId: string;
  @ApiProperty({ enum: REASONS }) @IsIn(REASONS) reason: string;
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @MaxLength(2000) details?: string;
}

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async create(user: AuthUser, dto: CreateReportDto) {
    await this.assertTargetVisible(user, dto.targetType, dto.targetId);
    const open = await this.prisma.report.findFirst({ where: { reporterId: user.id, targetType: dto.targetType, targetId: dto.targetId, status: { in: ['open', 'in_review'] } } });
    if (open) throw Errors.conflict('ALREADY_REPORTED', 'You have already reported this. Our team is looking into it.');
    const r = await this.prisma.report.create({ data: { reporterId: user.id, targetType: dto.targetType, targetId: dto.targetId, reason: dto.reason, details: dto.details ?? '' } });
    return { id: r.id, status: r.status, createdAt: r.createdAt.toISOString() };
  }

  async mine(userId: string) {
    const rows = await this.prisma.report.findMany({ where: { reporterId: userId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map((r) => ({ id: r.id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, status: r.status.replace('_', '-'), resolutionNote: r.resolutionNote ?? undefined, createdAt: r.createdAt.toISOString() }));
  }

  /** You can only report things you can see: an order must be yours, a message must be in your conversation. */
  private async assertTargetVisible(user: AuthUser, type: ReportTarget, id: string): Promise<void> {
    const found = await (async () => {
      switch (type) {
        case 'product': return this.prisma.product.findUnique({ where: { id }, select: { id: true } });
        case 'seller': return this.prisma.sellerProfile.findUnique({ where: { id }, select: { id: true } });
        case 'user': return /^[0-9a-f-]{36}$/.test(id) ? this.prisma.user.findUnique({ where: { id }, select: { id: true } }) : null;
        case 'order': return this.prisma.order.findFirst({ where: { number: id, OR: [{ buyerId: user.id }, ...(user.sellerId ? [{ shipments: { some: { sellerId: user.sellerId } } }] : [])] }, select: { id: true } });
        case 'message':
          return /^[0-9a-f-]{36}$/.test(id)
            ? this.prisma.message.findFirst({ where: { id, conversation: { OR: [{ buyerId: user.id }, ...(user.sellerId ? [{ sellerId: user.sellerId }] : [])] } }, select: { id: true } })
            : null;
      }
    })();
    if (!found) throw Errors.notFound('Report target');
  }
}

@ApiTags('Reports')
@ApiBearerAuth()
@Controller({ path: 'reports', version: '1' })
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @ApiOperation({ summary: 'Report a listing, shop, user, order or message to the moderators' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.reports.create(user, dto);
  }

  @Get('mine')
  mine(@CurrentUser() user: AuthUser) {
    return this.reports.mine(user.id);
  }
}

@Module({ controllers: [ReportsController], providers: [ReportsService] })
export class ReportsModule {}
