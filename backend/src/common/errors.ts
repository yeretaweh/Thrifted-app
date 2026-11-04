import { HttpException, HttpStatus } from '@nestjs/common';

export interface ErrorDetail {
  field?: string;
  message: string;
}

/**
 * An expected, client-facing failure. `code` is a stable machine-readable
 * identifier the frontend can branch on; `message` is safe to show users.
 */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    readonly code: string,
    message: string,
    readonly details?: ErrorDetail[],
  ) {
    super({ code, message, details }, status);
  }
}

export const Errors = {
  badRequest: (code: string, message: string, details?: ErrorDetail[]) => new AppError(HttpStatus.BAD_REQUEST, code, message, details),
  unauthorized: (code: string, message: string) => new AppError(HttpStatus.UNAUTHORIZED, code, message),
  forbidden: (message = 'You do not have permission to do that.', code = 'FORBIDDEN') => new AppError(HttpStatus.FORBIDDEN, code, message),
  notFound: (what: string) => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} not found.`),
  conflict: (code: string, message: string) => new AppError(HttpStatus.CONFLICT, code, message),
  unprocessable: (code: string, message: string, details?: ErrorDetail[]) => new AppError(HttpStatus.UNPROCESSABLE_ENTITY, code, message, details),
  badGateway: (code: string, message: string) => new AppError(HttpStatus.BAD_GATEWAY, code, message),
};
