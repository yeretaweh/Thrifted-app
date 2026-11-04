// Runs before each integration test file loads any app module (modules validate env on import).
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const state = JSON.parse(readFileSync(join(__dirname, '..', '..', '.test-db.json'), 'utf8')) as { url: string };
Object.assign(process.env, {
  NODE_ENV: 'test',
  LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
  DATABASE_URL: state.url,
  JWT_ACCESS_SECRET: 'test-only-placeholder-access-secret-0123456789',
  TOKEN_PEPPER: 'test-only-placeholder-pepper-0123456789',
  PAYMENT_PROVIDER: 'sandbox',
  SANDBOX_WEBHOOK_SECRET: 'test-only-placeholder-webhook-secret',
  MAIL_TRANSPORT: 'log',
  EXPOSE_DEV_EMAIL_PREVIEW: 'false',
  API_PUBLIC_URL: 'http://localhost:3999',
  APP_PUBLIC_URL: 'http://localhost:4200',
  CORS_ORIGINS: 'http://localhost:4200',
  RATE_LIMIT_MAX: '100000',
  AUTH_RATE_LIMIT_MAX: process.env.TEST_AUTH_RATE_LIMIT_MAX ?? '100000',
  UPLOAD_DIR: mkdtempSync(join(tmpdir(), 'taweh-uploads-')),
  SWAGGER_ENABLED: 'false',
});
