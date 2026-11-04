import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, Observable } from 'rxjs';
import { RAW_RESPONSE } from './decorators';
import { Page } from './pagination';

/** Wraps successful responses as `{ data }`, or `{ data, meta }` for pages. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const raw = this.reflector.getAllAndOverride<boolean>(RAW_RESPONSE, [ctx.getHandler(), ctx.getClass()]);
    if (raw || ctx.getType() !== 'http') return next.handle();
    return next.handle().pipe(
      map((value) => {
        if (value instanceof Page) return { data: value.items, meta: value.meta };
        return { data: value ?? null };
      }),
    );
  }
}
