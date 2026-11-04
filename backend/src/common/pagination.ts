import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class PageQueryDto {
  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 24 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 24;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
}

/** A page of results; the response interceptor turns it into `{ data, meta }`. */
export class Page<T> {
  readonly meta: PageMeta;
  constructor(
    readonly items: T[],
    total: number,
    page: number,
    limit: number,
    extra: Record<string, unknown> = {},
  ) {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    this.meta = { page, limit, total, totalPages, hasNext: page < totalPages, ...extra };
  }
}

export const skipTake = (q: { page: number; limit: number }) => ({ skip: (q.page - 1) * q.limit, take: q.limit });
