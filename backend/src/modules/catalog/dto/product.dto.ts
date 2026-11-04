import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, Length, Matches, Max, MaxLength, Min,
  ValidateNested,
} from 'class-validator';
import { API_CONDITIONS, API_DEPARTMENTS, API_SIZE_SYSTEMS } from '../../../common/enums';
import { Clean, CleanMultiline } from '../../../common/text';

export class VariantInputDto {
  @ApiProperty({ example: 'M', description: 'Size or option label (e.g. "256GB")' })
  @Clean()
  @IsString()
  @Length(1, 40)
  label: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(0)
  @Max(10_000)
  stock: number;
}

export class SpecInputDto {
  @ApiProperty({ example: 'RAM' }) @Clean() @IsString() @Length(1, 40) label: string;
  @ApiProperty({ example: '8GB' }) @Clean() @IsString() @Length(1, 120) value: string;
}

export class ImageInputDto {
  @ApiProperty({ description: 'Key returned by POST /uploads/product-images' })
  @IsString()
  @Matches(/^products\/[a-z0-9-]+\/[0-9a-f-]{36}$/)
  storageKey: string;

  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(160) alt?: string;
}

export class CreateProductDto {
  @ApiProperty() @Clean() @IsString() @Length(4, 120) title: string;
  @ApiProperty({ example: 'Nike' }) @Clean() @IsString() @Length(1, 60) brand: string;
  @ApiPropertyOptional({ example: 'iPhone 15', description: 'Model name/number for electronics and appliances' }) @IsOptional() @Clean() @IsString() @MaxLength(80) model?: string;
  @ApiProperty({ enum: API_DEPARTMENTS }) @IsIn(API_DEPARTMENTS) department: (typeof API_DEPARTMENTS)[number];
  @ApiProperty({ example: 'shoes' }) @IsString() @Matches(/^[a-z0-9-]{1,60}$/) category: string;
  @ApiPropertyOptional({ type: [String], example: ['smartphones', 'iphones'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6)
  @Matches(/^[a-z0-9-]{1,60}$/, { each: true })
  subcategories?: string[];
  @ApiPropertyOptional({ example: 'sneakers', description: 'Item type (hoodie, watch, backpack…); defaults to the first subcategory or category' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]{1,40}$/)
  type?: string;
  @ApiProperty() @CleanMultiline() @IsString() @Length(20, 5000) description: string;
  @ApiPropertyOptional() @IsOptional() @Clean() @IsString() @MaxLength(120) material?: string;
  @ApiPropertyOptional({ example: '90s' }) @IsOptional() @Clean() @IsString() @MaxLength(20) era?: string;
  @ApiProperty({ enum: API_CONDITIONS }) @IsIn(API_CONDITIONS) condition: (typeof API_CONDITIONS)[number];
  @ApiPropertyOptional() @IsOptional() @CleanMultiline() @IsString() @MaxLength(500) conditionNote?: string;
  @ApiProperty({ description: 'Cedis', example: 180 }) @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1_000_000) price: number;
  @ApiPropertyOptional({ description: 'Pre-markdown price in cedis; must exceed price' }) @IsOptional() @IsNumber({ maxDecimalPlaces: 2 }) @Min(1) @Max(1_000_000) originalPrice?: number;
  @ApiProperty({ enum: API_SIZE_SYSTEMS }) @IsIn(API_SIZE_SYSTEMS) sizeSystem: (typeof API_SIZE_SYSTEMS)[number];
  @ApiPropertyOptional({ example: 'Storage' }) @IsOptional() @Clean() @IsString() @Length(1, 30) optionLabel?: string;
  @ApiProperty({ type: [VariantInputDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => VariantInputDto) sizes: VariantInputDto[];
  @ApiProperty({ type: [String], example: ['Black'] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @IsString({ each: true }) colors: string[];
  @ApiPropertyOptional({ type: [SpecInputDto] }) @IsOptional() @IsArray() @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => SpecInputDto) specs?: SpecInputDto[];
  @ApiPropertyOptional({ example: '6-month seller warranty' }) @IsOptional() @Clean() @IsString() @MaxLength(200) warranty?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(12) @IsString({ each: true }) @MaxLength(30, { each: true }) tags?: string[];
  @ApiProperty({ type: [ImageInputDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(8) @ValidateNested({ each: true }) @Type(() => ImageInputDto) images: ImageInputDto[];
  @ApiPropertyOptional({ enum: ['active', 'draft'], default: 'active' }) @IsOptional() @IsIn(['active', 'draft']) status?: 'active' | 'draft';
}

/** Any listing field can be changed; omitted fields are left as they are. */
export class UpdateProductDto extends PartialType(OmitType(CreateProductDto, ['originalPrice', 'status'] as const)) {
  @ApiPropertyOptional({ description: 'Pre-markdown price in cedis. Pass null to remove a markdown.', nullable: true, type: Number })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(1_000_000)
  originalPrice?: number | null;

  @ApiPropertyOptional({ description: 'Set available stock per existing option label, e.g. {"M": 2, "L": 0}', type: 'object', additionalProperties: { type: 'integer' } })
  @IsOptional()
  @IsObject()
  stock?: Record<string, number>;

  @ApiPropertyOptional({ enum: ['active', 'paused', 'draft'] })
  @IsOptional()
  @IsIn(['active', 'paused', 'draft'])
  status?: 'active' | 'paused' | 'draft';
}

export class ProductStatusDto {
  @ApiProperty({ enum: ['active', 'paused'] }) @IsIn(['active', 'paused']) status: 'active' | 'paused';
}

export class SellerProductsQueryDto {
  @ApiPropertyOptional({ enum: ['all', 'active', 'paused', 'draft', 'sold-out', 'low', 'archived', 'removed'] })
  @IsOptional()
  @IsIn(['all', 'active', 'paused', 'draft', 'sold-out', 'low', 'archived', 'removed'])
  status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) page = 1;
  @ApiPropertyOptional({ default: 100 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(500) limit = 100;
}
