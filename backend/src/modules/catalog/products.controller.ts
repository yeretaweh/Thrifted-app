import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';
import { AuthUser, CurrentUser, Public, Roles } from '../../common/decorators';
import { CategoriesService } from './categories.service';
import { CreateProductDto, ProductStatusDto, UpdateProductDto } from './dto/product.dto';
import { SearchProductsDto, SuggestDto } from './dto/search.dto';
import { ProductsService } from './products.service';
import { SearchService } from './search.service';
import { ProductIdPipe } from './product-id.pipe';

class LimitDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(24) limit = 12;
}

@ApiTags('Products')
@Controller({ path: 'products', version: '1' })
export class ProductsController {
  constructor(
    private readonly products: ProductsService,
    private readonly search: SearchService,
  ) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Search and browse listings', description: 'Filtering, sorting, pagination and facets. `meta.facets` holds filter counts; `meta.scopeTotal` the count before refinements.' })
  list(@Query() q: SearchProductsDto) {
    return this.search.search(q);
  }

  @Public()
  @Get('catalog')
  @ApiOperation({ summary: 'Snapshot of every live listing (ETag-cached)', description: 'Used by the storefront for instant rails and recommendations. Capped at 2,000 items.' })
  catalog() {
    return this.products.catalog();
  }

  @Public()
  @Get('suggest')
  @ApiOperation({ summary: 'Search-as-you-type suggestions: products, categories, brands' })
  suggest(@Query() q: SuggestDto) {
    return this.search.suggest(q.q, q.limit);
  }

  @Public()
  @Get(':id')
  @ApiOperation({ summary: 'One listing (paused/draft listings only for their seller and admins)' })
  get(@Param('id', ProductIdPipe) id: string, @CurrentUser() user?: AuthUser) {
    return this.products.getVisible(id, user);
  }

  @Public()
  @Get(':id/related')
  related(@Param('id', ProductIdPipe) id: string, @Query() q: LimitDto) {
    return this.search.related(id, q.limit);
  }

  @Post()
  @Roles('seller')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a listing (upload photos first via POST /uploads/product-images)' })
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateProductDto) {
    return this.products.create(user, dto);
  }

  @Patch(':id')
  @Roles('seller', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Edit a listing: details, price, markdown, stock, photos, status (owner or admin)' })
  update(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string, @Body() dto: UpdateProductDto) {
    return this.products.update(user, id, dto);
  }

  @Post(':id/status')
  @Roles('seller', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Pause or re-activate a listing' })
  status(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string, @Body() dto: ProductStatusDto) {
    return this.products.setStatus(user, id, dto.status);
  }

  @Delete(':id')
  @Roles('seller', 'admin')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a listing (archived instead if it has order history)' })
  remove(@CurrentUser() user: AuthUser, @Param('id', ProductIdPipe) id: string) {
    return this.products.remove(user, id);
  }
}

@ApiTags('Categories')
@Controller({ path: 'categories', version: '1' })
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Department → category → subcategory tree' })
  tree() {
    return this.categories.tree();
  }
}
