import { Controller, Get, Global, Module, Query } from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { Public } from '../../common/decorators';
import { GHANA_REGIONS } from '../../common/validation';
import { PricingService } from './pricing.service';

class ShippingQueryDto {
  @ApiPropertyOptional({ enum: GHANA_REGIONS })
  @IsOptional()
  @IsIn(GHANA_REGIONS as unknown as string[])
  region?: string;
}

@ApiTags('Shipping')
@Controller({ path: 'shipping', version: '1' })
export class ShippingController {
  constructor(private readonly pricing: PricingService) {}

  @Public()
  @Get('methods')
  @ApiOperation({ summary: 'Delivery options; `available` reflects the region when given' })
  methods(@Query() q: ShippingQueryDto) {
    return this.pricing.shippingMethods(q.region);
  }
}

@Global()
@Module({ controllers: [ShippingController], providers: [PricingService], exports: [PricingService] })
export class PricingModule {}
