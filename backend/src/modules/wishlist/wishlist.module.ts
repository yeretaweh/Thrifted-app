import { Body, Controller, Delete, Get, HttpCode, Injectable, Module, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, Matches } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PrismaService } from '../../prisma/prisma.service';
import { ProductIdPipe } from '../catalog/product-id.pipe';
import { productInclude, toProductDto } from '../catalog/product.mapper';

const MAX_ITEMS = 500;

@Injectable()
export class WishlistService {
  constructor(private readonly prisma: PrismaService) {}

  /** Saved items, newest first. Listings that went offline are kept but flagged. */
  async list(userId: string) {
    const rows = await this.prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, include: { product: { include: productInclude } } });
    return rows.map((r) => ({ savedAt: r.createdAt.toISOString(), available: r.product.status === 'active', product: toProductDto(r.product) }));
  }

  async ids(userId: string): Promise<string[]> {
    const rows = await this.prisma.wishlistItem.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, select: { productId: true } });
    return rows.map((r) => r.productId);
  }

  async add(userId: string, productId: string): Promise<string[]> {
    const product = await this.prisma.product.findUnique({ where: { id: productId }, select: { status: true } });
    if (!product || product.status !== 'active') throw Errors.notFound('Product');
    if ((await this.prisma.wishlistItem.count({ where: { userId } })) >= MAX_ITEMS) throw Errors.unprocessable('WISHLIST_FULL', `You can save up to ${MAX_ITEMS} items.`);
    const created = await this.prisma.wishlistItem.createMany({ data: [{ userId, productId }], skipDuplicates: true });
    // Saves are a demand signal for "Trending".
    if (created.count) await this.prisma.product.updateMany({ where: { id: productId, popularity: { lt: 100 } }, data: { popularity: { increment: 1 } } });
    return this.ids(userId);
  }

  async remove(userId: string, productId: string): Promise<string[]> {
    await this.prisma.wishlistItem.deleteMany({ where: { userId, productId } });
    return this.ids(userId);
  }

  async merge(userId: string, productIds: string[]): Promise<string[]> {
    const live = await this.prisma.product.findMany({ where: { id: { in: productIds }, status: 'active' }, select: { id: true } });
    await this.prisma.wishlistItem.createMany({ data: live.map((p) => ({ userId, productId: p.id })), skipDuplicates: true });
    return this.ids(userId);
  }
}

class MergeWishlistDto {
  @ApiProperty({ type: [String] }) @IsArray() @ArrayMaxSize(200) @Matches(/^[a-z0-9-]{1,80}$/, { each: true }) productIds: string[];
}

@ApiTags('Wishlist')
@ApiBearerAuth()
@Controller({ path: 'wishlist', version: '1' })
export class WishlistController {
  constructor(private readonly wishlist: WishlistService) {}

  @Get()
  @ApiOperation({ summary: 'Saved items with product details' })
  list(@CurrentUser() user: AuthUser) {
    return this.wishlist.list(user.id);
  }

  @Get('ids')
  ids(@CurrentUser() user: AuthUser) {
    return this.wishlist.ids(user.id);
  }

  @Put(':productId')
  @ApiOperation({ summary: 'Save an item (idempotent). Returns saved ids.' })
  add(@CurrentUser() user: AuthUser, @Param('productId', ProductIdPipe) id: string) {
    return this.wishlist.add(user.id, id);
  }

  @Delete(':productId')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthUser, @Param('productId', ProductIdPipe) id: string) {
    return this.wishlist.remove(user.id, id);
  }

  @Post('merge')
  merge(@CurrentUser() user: AuthUser, @Body() dto: MergeWishlistDto) {
    return this.wishlist.merge(user.id, dto.productIds);
  }
}

@Module({ controllers: [WishlistController], providers: [WishlistService] })
export class WishlistModule {}
