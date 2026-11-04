import { Injectable, PipeTransform } from '@nestjs/common';
import { Errors } from '../../common/errors';

/** Product ids are lower-case slugs; anything else is rejected before touching the database. */
@Injectable()
export class ProductIdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (typeof value !== 'string' || !/^[a-z0-9-]{1,80}$/.test(value)) throw Errors.notFound('Product');
    return value;
  }
}
