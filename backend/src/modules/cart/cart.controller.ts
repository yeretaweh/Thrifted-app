import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsInt, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { Clean } from '../../common/text';
import { CartService } from './cart.service';

export class CartLineDto {
  @ApiProperty({ example: 'iphone-15-128gb' }) @IsString() @Matches(/^[a-z0-9-]{1,80}$/) productId: string;
  @ApiProperty({ example: '128GB', description: 'Size or option label' }) @Clean() @IsString() @Length(1, 40) size: string;
  @ApiProperty({ example: 'Blue' }) @Clean() @IsString() @Length(1, 40) color: string;
  @ApiProperty({ example: 1 }) @Type(() => Number) @IsInt() @Min(1) @Max(20) qty: number;
}

class QtyDto {
  @ApiProperty() @Type(() => Number) @IsInt() @Min(1) @Max(20) qty: number;
}

class MergeDto {
  @ApiProperty({ type: [CartLineDto] }) @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => CartLineDto) items: CartLineDto[];
}

class PromoDto {
  @ApiProperty({ example: 'THRIFT10' }) @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @IsString() @Length(2, 30) code: string;
}

@ApiTags('Cart')
@ApiBearerAuth()
@Roles('buyer')
@Controller({ path: 'cart', version: '1' })
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({ summary: 'My bag with live prices, stock problems and promo discount' })
  get(@CurrentUser() user: AuthUser) {
    return this.cart.get(user.id);
  }

  @Post('items')
  @ApiOperation({ summary: 'Add an item (size/option + colour). Fails with 422 if stock is insufficient.' })
  add(@CurrentUser() user: AuthUser, @Body() dto: CartLineDto) {
    return this.cart.add(user.id, dto);
  }

  @Patch('items/:id')
  @ApiOperation({ summary: 'Change quantity (clamped to available stock)' })
  setQty(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: QtyDto) {
    return this.cart.setQty(user.id, id, dto.qty);
  }

  @Delete('items/:id')
  remove(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.cart.remove(user.id, id);
  }

  @Post('merge')
  @ApiOperation({ summary: 'Merge a guest bag after signing in' })
  merge(@CurrentUser() user: AuthUser, @Body() dto: MergeDto) {
    return this.cart.merge(user.id, dto.items);
  }

  @Post('fix')
  @ApiOperation({ summary: 'Trim quantities to available stock and drop sold-out lines' })
  fix(@CurrentUser() user: AuthUser) {
    return this.cart.fix(user.id);
  }

  @Post('promo')
  applyPromo(@CurrentUser() user: AuthUser, @Body() dto: PromoDto) {
    return this.cart.applyPromo(user.id, dto.code);
  }

  @Delete('promo')
  clearPromo(@CurrentUser() user: AuthUser) {
    return this.cart.clearPromo(user.id);
  }

  @Delete()
  clear(@CurrentUser() user: AuthUser) {
    return this.cart.clear(user.id);
  }
}
