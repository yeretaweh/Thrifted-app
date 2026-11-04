import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, MaxLength, Min } from 'class-validator';
import { Prisma, Review } from '@prisma/client';
import { AuthUser, CurrentUser, Public, Roles } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { Page, PageQueryDto, skipTake } from '../../common/pagination';
import { Clean, CleanMultiline } from '../../common/text';
import { PrismaService, Tx } from '../../prisma/prisma.service';
import { ProductIdPipe } from '../catalog/product-id.pipe';
import { CommerceModule } from '../orders/commerce.module';
import { OrdersService } from '../orders/orders.service';

class ReviewDto {
  @ApiProperty({ minimum: 1, maximum: 5 }) @Type(() => Number) @IsInt() @Min(1) @Max(5) rating: number;
  @ApiProperty() @Clean() @IsString() @Length(3, 120) title: string;
  @ApiProperty() @CleanMultiline() @IsString() @Length(10, 3000) body: string;
  @ApiPropertyOptional({ description: 'Size bought, shown with the review' }) @IsOptional() @Clean() @IsString() @MaxLength(40) size?: string;
}

class UpdateReviewDto {
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(5) rating?: number;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(3, 120) title?: string;
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @Length(10, 3000) body?: string;
}

class ReviewListDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['newest', 'highest', 'lowest'] }) @IsOptional() @IsIn(['newest', 'highest', 'lowest']) sort?: 'newest' | 'highest' | 'lowest';
}

const toReviewDto = (r: Review) => ({
  id: r.id,
  productId: r.productId,
  author: r.authorName,
  rating: r.rating,
  title: r.title,
  body: r.body,
  size: r.size ?? undefined,
  verified: r.verified,
  createdAt: r.createdAt.toISOString(),
  mine: false,
  userId: r.userId ?? undefined,
});

@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly orders: OrdersService,
  ) {}

  async list(productId: string, q: ReviewListDto, viewer?: AuthUser) {
    const where: Prisma.ReviewWhereInput = { productId, status: 'published' };
    const orderBy: Prisma.ReviewOrderByWithRelationInput[] =
      q.sort === 'highest' ? [{ rating: 'desc' }, { createdAt: 'desc' }] : q.sort === 'lowest' ? [{ rating: 'asc' }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }];
    const [rows, total, dist] = await Promise.all([
      this.prisma.review.findMany({ where, orderBy, ...skipTake(q) }),
      this.prisma.review.count({ where }),
      this.prisma.review.groupBy({ by: ['rating'], where, _count: true }),
    ]);
    const distribution = [1, 2, 3, 4, 5].map((n) => dist.find((d) => d.rating === n)?._count ?? 0) as [number, number, number, number, number];
    const sum = dist.reduce((s, d) => s + d.rating * d._count, 0);
    const summary = { average: total ? Math.round((sum / total) * 10) / 10 : 0, count: total, distribution };
    return new Page(rows.map((r) => ({ ...toReviewDto(r), mine: !!viewer && r.userId === viewer.id })), total, q.page, q.limit, { summary });
  }

  async eligibility(user: AuthUser, productId: string) {
    if (user.role !== 'buyer') return { canReview: false, reason: 'Only buyers can review items.' };
    const existing = await this.prisma.review.findUnique({ where: { productId_userId: { productId, userId: user.id } } });
    if (existing) return { canReview: false, reason: 'You have already reviewed this item.', reviewId: existing.id };
    const item = await this.orders.purchasedItem(user.id, productId);
    return item ? { canReview: true, size: item.variantLabel } : { canReview: false, reason: 'Only shoppers who bought this item can review it.' };
  }

  /** Reviews are limited to buyers with a paid or delivered order for the product — every review is a verified purchase. */
  async create(user: AuthUser, productId: string, dto: ReviewDto) {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { id: true } });
    if (!product) throw Errors.notFound('Product');
    const item = await this.orders.purchasedItem(user.id, productId);
    if (!item) throw Errors.forbidden('Only shoppers who bought this item can review it.', 'NOT_PURCHASED');
    try {
      const review = await this.prisma.$transaction(async (tx) => {
        const r = await tx.review.create({
          data: { productId, userId: user.id, orderItemId: item.id, authorName: user.name, rating: dto.rating, title: dto.title, body: dto.body, size: dto.size ?? item.variantLabel, verified: true },
        });
        await this.recompute(tx, productId);
        return r;
      });
      return { ...toReviewDto(review), mine: true };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw Errors.conflict('ALREADY_REVIEWED', 'You have already reviewed this item.');
      throw err;
    }
  }

  async update(user: AuthUser, id: string, dto: UpdateReviewDto) {
    const r = await this.prisma.review.findFirst({ where: { id, userId: user.id } });
    if (!r) throw Errors.notFound('Review');
    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.review.update({ where: { id }, data: dto });
      await this.recompute(tx, r.productId);
      return u;
    });
    return { ...toReviewDto(updated), mine: true };
  }

  async remove(user: AuthUser, id: string): Promise<void> {
    const r = await this.prisma.review.findFirst({ where: { id, ...(user.role === 'admin' ? {} : { userId: user.id }) } });
    if (!r) throw Errors.notFound('Review');
    await this.prisma.$transaction(async (tx) => {
      await tx.review.delete({ where: { id } });
      await this.recompute(tx, r.productId);
    });
  }

  /** Keep the product's and the shop's denormalised rating in step with published reviews. */
  async recompute(tx: Tx, productId: string): Promise<void> {
    const agg = await tx.review.aggregate({ where: { productId, status: 'published' }, _avg: { rating: true }, _count: true });
    const p = await tx.product.update({ where: { id: productId }, data: { ratingAvg: agg._avg.rating ?? 0, ratingCount: agg._count }, select: { sellerId: true } });
    const shop = await tx.review.aggregate({ where: { product: { sellerId: p.sellerId }, status: 'published' }, _avg: { rating: true }, _count: true });
    await tx.sellerProfile.update({ where: { id: p.sellerId }, data: { ratingAvg: shop._avg.rating ?? 0, ratingCount: shop._count } });
  }
}

@ApiTags('Reviews')
@Controller({ version: '1' })
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Public()
  @Get('products/:id/reviews')
  @ApiOperation({ summary: 'Published reviews with rating summary (meta.summary)' })
  list(@Param('id', ProductIdPipe) id: string, @Query() q: ReviewListDto, @CurrentUser() user?: AuthUser) {
    return this.reviews.list(id, q, user);
  }

  @Get('products/:id/reviews/eligibility')
  @ApiBearerAuth()
  eligibility(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string) {
    return this.reviews.eligibility(user, id);
  }

  @Post('products/:id/reviews')
  @Roles('buyer')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Review a product you bought (one review per product)' })
  create(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string, @Body() dto: ReviewDto) {
    return this.reviews.create(user, id, dto);
  }

  @Patch('reviews/:id')
  @Roles('buyer')
  @ApiBearerAuth()
  update(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReviewDto) {
    return this.reviews.update(user, id, dto);
  }

  @Delete('reviews/:id')
  @Roles('buyer', 'admin')
  @HttpCode(204)
  @ApiBearerAuth()
  async remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    await this.reviews.remove(user, id);
  }
}

@Module({ imports: [CommerceModule], controllers: [ReviewsController], providers: [ReviewsService], exports: [ReviewsService] })
export class ReviewsModule {}
