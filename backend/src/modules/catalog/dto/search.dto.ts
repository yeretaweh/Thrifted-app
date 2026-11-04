import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { API_CONDITIONS, API_DEPARTMENTS, SORT_KEYS, SortKey } from '../../../common/enums';
import { COLLECTIONS, CollectionSlug } from '../taxonomy';

/** Accepts `a,b` or repeated `?x=a&x=b`. */
const list = () =>
  Transform(({ value }) => {
    if (value === undefined || value === null || value === '') return undefined;
    const arr = Array.isArray(value) ? value : String(value).split(',');
    return arr.map((v) => String(v).trim()).filter(Boolean);
  });

const bool = () => Transform(({ value }) => (value === undefined ? undefined : value === true || value === 'true' || value === '1'));

const SLUG = /^[a-z0-9-]{1,60}$/;

export class SearchProductsDto {
  @ApiPropertyOptional({ enum: API_DEPARTMENTS }) @IsOptional() @IsIn(API_DEPARTMENTS) dept?: (typeof API_DEPARTMENTS)[number];
  @ApiPropertyOptional({ example: 'shoes' }) @IsOptional() @Matches(SLUG) category?: string;
  @ApiPropertyOptional({ example: 'iphones' }) @IsOptional() @Matches(SLUG) sub?: string;
  @ApiPropertyOptional({ enum: COLLECTIONS }) @IsOptional() @IsIn(COLLECTIONS) collection?: CollectionSlug;
  @ApiPropertyOptional() @IsOptional() @Matches(SLUG) sellerId?: string;
  @ApiPropertyOptional({ description: 'Free-text search' }) @IsOptional() @IsString() @MaxLength(100) q?: string;

  @ApiPropertyOptional({ type: [String] }) @IsOptional() @list() @IsArray() @ArrayMaxSize(30) @Matches(SLUG, { each: true }) categories?: string[];
  @ApiPropertyOptional({ type: [String], enum: API_DEPARTMENTS }) @IsOptional() @list() @IsArray() @IsIn(API_DEPARTMENTS, { each: true }) departments?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @list() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(40, { each: true }) sizes?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @list() @IsArray() @ArrayMaxSize(30) @IsString({ each: true }) @MaxLength(40, { each: true }) colors?: string[];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @list() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) @MaxLength(60, { each: true }) brands?: string[];
  @ApiPropertyOptional({ type: [String], enum: API_CONDITIONS }) @IsOptional() @list() @IsArray() @IsIn(API_CONDITIONS, { each: true }) conditions?: string[];
  @ApiPropertyOptional({ type: [String], description: 'Spec filters as key:value, e.g. ram:8GB or storage:256GB' })
  @IsOptional()
  @list()
  @IsArray()
  @ArrayMaxSize(10)
  @Matches(/^[a-z-]{2,20}:.{1,40}$/, { each: true })
  spec?: string[];

  @ApiPropertyOptional({ description: 'Cedis' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) minPrice?: number;
  @ApiPropertyOptional({ description: 'Cedis' }) @IsOptional() @Type(() => Number) @IsNumber() @Min(0) maxPrice?: number;
  @ApiPropertyOptional() @IsOptional() @bool() @IsBoolean() inStock?: boolean;
  @ApiPropertyOptional() @IsOptional() @bool() @IsBoolean() onSale?: boolean;
  @ApiPropertyOptional({ enum: SORT_KEYS }) @IsOptional() @IsIn(SORT_KEYS) sort?: SortKey;
  @ApiPropertyOptional({ default: true, description: 'Include filter facets in meta' }) @IsOptional() @bool() @IsBoolean() facets?: boolean;

  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(1000) page = 1;
  @ApiPropertyOptional({ default: 24 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit = 24;
}

export class SuggestDto {
  @ApiPropertyOptional() @IsString() @MaxLength(100) q: string;
  @ApiPropertyOptional({ default: 6 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(12) limit = 6;
}
