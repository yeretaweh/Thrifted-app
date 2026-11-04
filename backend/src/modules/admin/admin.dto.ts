import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsDate, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { API_DEPARTMENTS } from '../../common/enums';
import { PageQueryDto } from '../../common/pagination';
import { Clean, CleanMultiline } from '../../common/text';

export class AdminSearchDto extends PageQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(30) status?: string;
  @ApiPropertyOptional() @IsOptional() @IsIn(['buyer', 'seller', 'admin']) role?: 'buyer' | 'seller' | 'admin';
  @ApiPropertyOptional() @IsOptional() @IsIn(['paystack', 'sandbox', 'cod']) provider?: 'paystack' | 'sandbox' | 'cod';
}

export class UserStatusDto {
  @ApiProperty({ enum: ['active', 'suspended'] }) @IsIn(['active', 'suspended']) status: 'active' | 'suspended';
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(300) reason?: string;
}

export class VerifySellerDto {
  @ApiProperty() @IsBoolean() verified: boolean;
}

export class ModerateProductDto {
  @ApiProperty({ enum: ['remove', 'restore'] }) @IsIn(['remove', 'restore']) action: 'remove' | 'restore';
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @MaxLength(500) note?: string;
}

export class AdminCancelDto {
  @ApiProperty() @Clean() @IsString() @Length(3, 300) reason: string;
}

export class ResolveReportDto {
  @ApiProperty({ enum: ['in-review', 'resolved', 'dismissed'] }) @IsIn(['in-review', 'resolved', 'dismissed']) status: 'in-review' | 'resolved' | 'dismissed';
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @MaxLength(1000) resolutionNote?: string;
}

export class CreateCategoryDto {
  @ApiProperty({ enum: API_DEPARTMENTS }) @IsIn(API_DEPARTMENTS) department: (typeof API_DEPARTMENTS)[number];
  @ApiProperty() @Matches(/^[a-z0-9-]{2,60}$/) slug: string;
  @ApiProperty() @Clean() @IsString() @Length(2, 60) name: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() parentId?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @Length(2, 60) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) sortOrder?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}

export class PromotionDto {
  @ApiProperty({ example: 'HARMATTAN20' }) @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value)) @Matches(/^[A-Z0-9]{3,30}$/) code: string;
  @ApiProperty() @Clean() @IsString() @Length(3, 120) description: string;
  @ApiProperty({ enum: ['percent', 'fixed'] }) @IsIn(['percent', 'fixed']) type: 'percent' | 'fixed';
  @ApiProperty({ description: 'Percent (1–100), or cedis for fixed' }) @Type(() => Number) @Min(0.01) @Max(100_000) value: number;
  @ApiPropertyOptional({ description: 'Cedis' }) @IsOptional() @Type(() => Number) @Min(0) minSubtotal?: number;
  @ApiPropertyOptional({ description: 'Cedis' }) @IsOptional() @Type(() => Number) @Min(0) maxDiscount?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() startsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @Type(() => Date) @IsDate() endsAt?: Date;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) maxRedemptions?: number;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(1) perUserLimit?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() active?: boolean;
}
