import { INestApplication, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Errors } from './common/errors';
import type { Env } from './config/env';
import type { ValidationError } from 'class-validator';

/** Nested DTO errors become `address.phone`-style field paths. */
function flattenValidation(e: ValidationError, prefix = ''): { field: string; message: string }[] {
  const field = prefix ? `${prefix}.${e.property}` : e.property;
  const own = Object.values(e.constraints ?? {}).map((message) => ({ field, message }));
  return [...own, ...(e.children ?? []).flatMap((c) => flattenValidation(c, field))];
}

/** Applies security middleware, validation, versioning and docs. Shared by `main.ts` and the test harness. */
export function configureApp(app: NestExpressApplication, env: Env): INestApplication {
  app.useLogger(app.get(Logger));
  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(
    helmet({
      // The API serves JSON plus one sandbox HTML page that sets its own CSP.
      contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
      crossOriginResourcePolicy: { policy: 'cross-origin' }, // product photos are embedded by the storefront
      hsts: env.NODE_ENV === 'production' ? { maxAge: 31_536_000, includeSubDomains: true } : false,
    }),
  );
  app.enableCors({
    origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
    exposedHeaders: ['X-Request-Id'],
    maxAge: 600,
  });
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('urlencoded', { extended: false, limit: '64kb' });

  const uploads = resolve(env.UPLOAD_DIR);
  mkdirSync(uploads, { recursive: true });
  app.use(
    '/uploads',
    express.static(uploads, {
      index: false,
      dotfiles: 'deny',
      immutable: true,
      maxAge: '365d',
      setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
    }),
  );

  app.setGlobalPrefix('api', { exclude: [] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
      exceptionFactory: (errors) => {
        const details = errors.flatMap((e) => flattenValidation(e));
        return Errors.badRequest('VALIDATION_FAILED', details[0]?.message ?? 'Some fields are invalid.', details);
      },
    }),
  );
  app.enableShutdownHooks();

  if (env.SWAGGER_ENABLED) {
    const config = new DocumentBuilder()
      .setTitle('Taweh Shops API')
      .setDescription(
        'Marketplace API for pre-loved fashion and tech in Ghana.\n\n' +
          'Responses are `{ data }` (or `{ data, meta }` for pages). Errors are `{ error: { status, code, message, details?, requestId } }`.\n\n' +
          'Authenticate with `POST /api/v1/auth/login`, then send `Authorization: Bearer <accessToken>`. The refresh token lives in an httpOnly cookie used by `POST /api/v1/auth/refresh`.\n\n' +
          'Amounts are in Ghana cedis (GHS).',
      )
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('taweh_rt')
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config), { jsonDocumentUrl: 'api/docs/openapi.json' });
  }
  return app;
}
