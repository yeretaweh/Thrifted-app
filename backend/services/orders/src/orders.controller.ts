import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import {
  CreateOrderDto,
  CurrentTenant,
  OrderView,
  TenantContext,
  TenantGuard,
} from '@thrifted/contracts';
import { OrdersService } from './orders.service';

@Controller('orders')
@UseGuards(TenantGuard)
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentTenant() tenant: TenantContext): Promise<OrderView[]> {
    return this.orders.list(tenant.sellerId);
  }

  @Post()
  create(@CurrentTenant() tenant: TenantContext, @Body() body: CreateOrderDto): Promise<OrderView> {
    return this.orders.create(tenant.sellerId, body);
  }

  @Get(':id')
  get(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<OrderView> {
    return this.orders.get(tenant.sellerId, id);
  }
}
