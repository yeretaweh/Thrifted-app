import { Body, Controller, Get, Param, Patch, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { AuthUser, CurrentUser, Public, Roles } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { Clean, CleanMultiline } from '../../common/text';
import { SellerProductsQueryDto } from '../catalog/dto/product.dto';
import { ProductsService } from '../catalog/products.service';
import { MessagingService } from '../messaging/messaging.service';
import { SellersService } from './sellers.service';

const RESPONSE_TIMES = ['within 30 minutes', 'within 1 hour', 'within 2 hours', 'within 4 hours', 'within a day'];

class UpdateShopDto {
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(3, 60) name?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(3, 80) location?: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(80) specialty?: string;
  @ApiPropertyOptional({ enum: RESPONSE_TIMES }) @IsOptional() @IsIn(RESPONSE_TIMES) responseTime?: string;
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @MaxLength(1000) bio?: string;
}

@ApiTags('Sellers')
@Controller({ path: 'sellers', version: '1' })
export class SellersController {
  constructor(
    private readonly sellers: SellersService,
    private readonly products: ProductsService,
    private readonly messaging: MessagingService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'All shops' })
  list() {
    return this.sellers.list();
  }

  // `me` routes are declared before `:id` so they aren't captured by it.

  @Get('me/profile')
  @Roles('seller')
  @ApiBearerAuth()
  mine(@CurrentUser() user: AuthUser) {
    return this.sellers.get(user.sellerId!);
  }

  @Patch('me/profile')
  @Roles('seller')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit my shop profile' })
  update(@CurrentUser() user: AuthUser, @Body() dto: UpdateShopDto) {
    return this.sellers.updateMine(user.sellerId!, dto);
  }

  @Get('me/dashboard')
  @Roles('seller')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Sales statistics, order pipeline, stock health for my shop' })
  async dashboard(@CurrentUser() user: AuthUser) {
    return this.sellers.dashboard(user.sellerId!, await this.messaging.unreadCount(user));
  }

  @Get('me/products')
  @Roles('seller')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'My listings including paused and draft (filter by status, low stock, sold out)' })
  myProducts(@CurrentUser() user: AuthUser, @Query() q: SellerProductsQueryDto) {
    return this.products.forSeller(user.sellerId!, q);
  }

  @Get('me/low-stock')
  @Roles('seller')
  @ApiBearerAuth()
  lowStock(@CurrentUser() user: AuthUser) {
    return this.products.lowStock(user.sellerId!);
  }

  @Get('me/reviews')
  @Roles('seller')
  @ApiBearerAuth()
  reviews(@CurrentUser() user: AuthUser) {
    return this.sellers.recentReviews(user.sellerId!);
  }

  @Public()
  @Get(':id')
  get(@Param('id') id: string) {
    if (!/^[a-z0-9-]{1,60}$/.test(id)) throw Errors.notFound('Shop');
    return this.sellers.get(id);
  }
}
