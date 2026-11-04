import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import { AppError, ErrorDetail } from './errors';

interface ErrorBody {
  error: { status: number; code: string; message: string; details?: ErrorDetail[]; requestId?: string };
}

/**
 * Every error leaves the API in one shape:
 *   { "error": { "status": 404, "code": "NOT_FOUND", "message": "...", "requestId": "..." } }
 * Unexpected errors are logged with their stack and returned as a generic 500
 * so internals (SQL, file paths, provider responses) never reach clients.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') return;
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request & { id?: string }>();
    const { status, code, message, details } = this.describe(exception);
    if (status >= 500) {
      this.logger.error({ err: exception, path: req.url, requestId: req.id }, `Unhandled error on ${req.method} ${req.url}`);
    }
    const body: ErrorBody = { error: { status, code, message, ...(details?.length ? { details } : {}), requestId: req.id ? String(req.id) : undefined } };
    if (!res.headersSent) res.status(status).json(body);
  }

  private describe(e: unknown): { status: number; code: string; message: string; details?: ErrorDetail[] } {
    if (e instanceof AppError) return { status: e.getStatus(), code: e.code, message: e.message, details: e.details };
    if (e instanceof ThrottlerException) {
      return { status: HttpStatus.TOO_MANY_REQUESTS, code: 'RATE_LIMITED', message: 'Too many requests. Please wait a moment and try again.' };
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') return { status: HttpStatus.CONFLICT, code: 'CONFLICT', message: 'That record already exists.' };
      if (e.code === 'P2025') return { status: HttpStatus.NOT_FOUND, code: 'NOT_FOUND', message: 'Record not found.' };
      if (e.code === 'P2003') return { status: HttpStatus.CONFLICT, code: 'CONFLICT', message: 'This record is still referenced by other data.' };
    }
    if (e instanceof HttpException) {
      const status = e.getStatus();
      const r = e.getResponse();
      const message = typeof r === 'string' ? r : ((r as { message?: string | string[] }).message ?? e.message);
      const code = status === 404 ? 'NOT_FOUND' : status === 413 ? 'PAYLOAD_TOO_LARGE' : status === 400 ? 'BAD_REQUEST' : HttpStatus[status] ?? 'ERROR';
      return { status, code, message: Array.isArray(message) ? message.join('; ') : message };
    }
    return { status: 500, code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' };
  }
}
