import { Global, Module } from '@nestjs/common';
import { CategoriesService } from './categories.service';
import { CategoriesController, ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { SearchService } from './search.service';

@Global()
@Module({
  controllers: [ProductsController, CategoriesController],
  providers: [ProductsService, SearchService, CategoriesService],
  exports: [ProductsService, SearchService, CategoriesService],
})
export class CatalogModule {}
