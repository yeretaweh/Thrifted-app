import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common';
import {
  CreateProductDto,
  CurrentTenant,
  ProductView,
  TenantContext,
  TenantGuard,
  UpdateInventoryDto,
} from '@thrifted/contracts';
import { CatalogService } from './catalog.service';

@Controller('products')
@UseGuards(TenantGuard)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get()
  list(@CurrentTenant() tenant: TenantContext): Promise<ProductView[]> {
    return this.catalog.list(tenant.sellerId);
  }

  @Post()
  create(@CurrentTenant() tenant: TenantContext, @Body() body: CreateProductDto): Promise<ProductView> {
    return this.catalog.create(tenant.sellerId, body);
  }

  @Patch(':id/inventory')
  updateInventory(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body() body: UpdateInventoryDto,
  ): Promise<ProductView> {
    return this.catalog.updateInventory(tenant.sellerId, id, body);
  }
}
