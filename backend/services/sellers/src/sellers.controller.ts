import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { CreateStoreDto, StoreView, UpdateSellerDomainsDto } from '@thrifted/contracts';
import { SellersService } from './sellers.service';

@Controller('sellers')
export class SellersController {
  constructor(private readonly sellers: SellersService) {}

  @Post()
  create(@Body() body: CreateStoreDto): Promise<StoreView> {
    return this.sellers.create(body);
  }

  @Get()
  list(@Query('domain') domain?: string): Promise<StoreView[] | StoreView> {
    if (domain) return this.sellers.getByCustomDomain(domain);
    return this.sellers.list();
  }

  @Get(':slug')
  getBySlug(@Param('slug') slug: string): Promise<StoreView> {
    return this.sellers.getBySlug(slug);
  }

  @Patch(':id/domains')
  updateDomains(@Param('id') id: string, @Body() body: UpdateSellerDomainsDto): Promise<StoreView> {
    return this.sellers.updateDomains(id, body);
  }
}
