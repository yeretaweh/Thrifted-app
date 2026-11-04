import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min, ValidateIf, ValidateNested } from 'class-validator';
import { Clean } from '../../../common/text';
import { AddressDto } from '../../users/dto/users.dto';

export class CheckoutDto {
  @ApiPropertyOptional({ description: 'A saved address id. Either this or `address`.' })
  @IsOptional()
  @IsUUID()
  addressId?: string;

  @ApiPropertyOptional({ type: AddressDto, description: 'A new delivery address' })
  @ValidateIf((o: CheckoutDto) => !o.addressId)
  @ValidateNested()
  @Type(() => AddressDto)
  address?: AddressDto;

  @ApiPropertyOptional({ default: false, description: 'Save a new address to the account' })
  @IsOptional()
  @IsBoolean()
  saveAddress?: boolean;

  @ApiProperty({ example: 'standard' })
  @IsString()
  @Matches(/^[a-z-]{2,30}$/)
  shippingMethod: string;

  @ApiProperty({ enum: ['momo', 'card', 'cod'] })
  @IsIn(['momo', 'card', 'cod'])
  paymentMethod: 'momo' | 'card' | 'cod';

  @ApiProperty({ description: 'Client-generated UUID; resubmitting the same key returns the same order instead of creating a second one.' })
  @IsUUID()
  idempotencyKey: string;

  @ApiPropertyOptional({ description: 'Total (cedis) the shopper was shown. If prices changed since, checkout stops with 409 PRICE_CHANGED instead of charging a different amount.' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  expectedTotal?: number;
}

export class QuoteDto {
  @ApiProperty({ example: 'standard' }) @IsString() @Matches(/^[a-z-]{2,30}$/) shippingMethod: string;
  @ApiProperty({ example: 'Greater Accra' }) @IsString() @MaxLength(40) region: string;
}

export class CancelOrderDto {
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(300) reason?: string;
}

export class AdvanceShipmentDto {
  @ApiPropertyOptional({ enum: ['shipped', 'out-for-delivery', 'delivered'], description: 'Target status; must be the next step. Defaults to the next step.' })
  @IsOptional()
  @IsIn(['shipped', 'out-for-delivery', 'delivered'])
  status?: 'shipped' | 'out-for-delivery' | 'delivered';

  @ApiPropertyOptional({ example: 'GHP-123456' })
  @IsOptional()
  @Clean()
  @IsString()
  @Length(0, 60)
  trackingNumber?: string;
}
