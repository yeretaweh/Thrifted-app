import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { AuthUser, CurrentUser, Roles } from '../../common/decorators';
import { Errors } from '../../common/errors';
import { PageQueryDto } from '../../common/pagination';
import { CheckoutService } from './checkout.service';
import { AdvanceShipmentDto, CancelOrderDto, CheckoutDto, QuoteDto } from './dto/checkout.dto';
import { OrderFilter, OrdersService, SellerOrderFilter } from './orders.service';

class OrderListDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'active', 'delivered', 'cancelled', 'pending-payment'] })
  @IsOptional()
  @IsIn(['all', 'active', 'delivered', 'cancelled', 'pending-payment'])
  filter?: OrderFilter;
}

class SellerOrderListDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'to-ship', 'in-transit', 'delivered', 'cancelled'] })
  @IsOptional()
  @IsIn(['all', 'to-ship', 'in-transit', 'delivered', 'cancelled'])
  filter?: SellerOrderFilter;
}

export const orderNumberParam = (v: string) => {
  if (!/^TW-\d{2}[A-Z0-9]{6,10}$/.test(v)) throw Errors.notFound('Order');
  return v;
};

@ApiTags('Orders')
@ApiBearerAuth()
@Roles('buyer')
@Controller({ version: '1' })
export class OrdersController {
  constructor(
    private readonly checkout: CheckoutService,
    private readonly orders: OrdersService,
  ) {}

  @Post('checkout/quote')
  @HttpCode(200)
  @ApiOperation({ summary: 'Price the current bag for a delivery option and region (server-side totals)' })
  quote(@CurrentUser() user: AuthUser, @Body() dto: QuoteDto) {
    return this.checkout.quote(user, dto);
  }

  @Post('orders')
  @ApiOperation({
    summary: 'Place an order from the bag',
    description: 'Idempotent per `idempotencyKey`. Cash on delivery orders are confirmed at once; Mobile Money/card orders hold stock and return `payment.authorizationUrl` for the hosted checkout.',
  })
  place(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto) {
    return this.checkout.placeOrder(user, dto);
  }

  @Get('orders')
  list(@CurrentUser() user: AuthUser, @Query() q: OrderListDto) {
    return this.orders.listMine(user.id, q);
  }

  @Get('orders/:number')
  get(@CurrentUser() user: AuthUser, @Param('number') number: string) {
    return this.orders.getMine(user.id, orderNumberParam(number));
  }

  @Post('orders/:number/cancel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cancel before any seller has shipped; restocks and refunds if paid' })
  cancel(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: CancelOrderDto) {
    return this.orders.cancelMine(user.id, orderNumberParam(number), dto.reason ?? '');
  }
}

@ApiTags('Seller orders')
@ApiBearerAuth()
@Roles('seller')
@Controller({ path: 'sellers/me/orders', version: '1' })
export class SellerOrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  @ApiOperation({ summary: 'Confirmed orders containing my items (meta.counts by shipment status)' })
  list(@CurrentUser() user: AuthUser, @Query() q: SellerOrderListDto) {
    return this.orders.listForSeller(user.sellerId!, q);
  }

  @Get(':number')
  get(@CurrentUser() user: AuthUser, @Param('number') number: string) {
    return this.orders.getForSeller(user.sellerId!, orderNumberParam(number));
  }

  @Post(':number/advance')
  @HttpCode(200)
  @ApiOperation({ summary: 'Move my shipment to the next status (processing → shipped → out-for-delivery → delivered)' })
  advance(@CurrentUser() user: AuthUser, @Param('number') number: string, @Body() dto: AdvanceShipmentDto) {
    return this.orders.advanceShipment(user, orderNumberParam(number), dto);
  }
}
