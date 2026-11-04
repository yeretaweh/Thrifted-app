import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const csv = z.string().transform((s) => s.split(',').map((x) => x.trim()).filter(Boolean));

/**
 * Every environment variable the API reads, validated once at startup. The
 * process refuses to boot with a missing or malformed value rather than
 * failing later in a request.
 */
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    /** Public URL of the API, used for webhook/callback URLs and uploaded file links. */
    API_PUBLIC_URL: z.string().url().default('http://localhost:3000'),
    /** Public URL of the storefront, used in emails and payment redirects. */
    APP_PUBLIC_URL: z.string().url().default('http://localhost:4200'),
    CORS_ORIGINS: csv.default(['http://localhost:4200']),
    /** Number of reverse proxies in front of the API (for correct client IPs and secure cookies). */
    TRUST_PROXY: z.coerce.number().int().min(0).default(0),

    DATABASE_URL: z.string().url(),

    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TTL_DAYS: z.coerce.number().int().positive().default(30),
    /** Refresh lifetime when "keep me signed in" is unticked. */
    REFRESH_SHORT_TTL_HOURS: z.coerce.number().int().positive().default(12),
    /** Keyed hash for one-time codes so a database leak doesn't reveal them. */
    TOKEN_PEPPER: z.string().min(32, 'TOKEN_PEPPER must be at least 32 characters'),
    COOKIE_SECURE: bool.optional(),
    REQUIRE_EMAIL_VERIFICATION: bool.default(false),

    RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().positive().default(60),
    RATE_LIMIT_MAX: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),

    PAYMENT_PROVIDER: z.enum(['paystack', 'sandbox']).default('sandbox'),
    PAYSTACK_SECRET_KEY: z.string().optional(),
    PAYSTACK_BASE_URL: z.string().url().default('https://api.paystack.co'),
    SANDBOX_WEBHOOK_SECRET: z.string().min(16).optional(),
    PAYMENT_RESERVATION_MINUTES: z.coerce.number().int().min(5).max(24 * 60).default(30),

    MAIL_TRANSPORT: z.enum(['smtp', 'log']).default('log'),
    SMTP_HOST: z.string().optional(),
    SMTP_PORT: z.coerce.number().int().positive().default(587),
    SMTP_SECURE: bool.default(false),
    SMTP_USER: z.string().optional(),
    SMTP_PASSWORD: z.string().optional(),
    MAIL_FROM: z.string().default('Taweh Shops <no-reply@example.com>'),
    /** Development only: include one-time codes in API responses when no mail server is connected. */
    EXPOSE_DEV_EMAIL_PREVIEW: bool.default(false),

    UPLOAD_DIR: z.string().default('uploads'),
    UPLOAD_MAX_BYTES: z.coerce.number().int().positive().default(5 * 1024 * 1024),

    SWAGGER_ENABLED: bool.optional(),
  })
  .superRefine((env, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (env.PAYMENT_PROVIDER === 'paystack' && !env.PAYSTACK_SECRET_KEY) issue('PAYSTACK_SECRET_KEY', 'required when PAYMENT_PROVIDER=paystack');
    if (env.PAYMENT_PROVIDER === 'sandbox' && !env.SANDBOX_WEBHOOK_SECRET) issue('SANDBOX_WEBHOOK_SECRET', 'required when PAYMENT_PROVIDER=sandbox');
    if (env.MAIL_TRANSPORT === 'smtp' && !env.SMTP_HOST) issue('SMTP_HOST', 'required when MAIL_TRANSPORT=smtp');
    if (env.NODE_ENV === 'production') {
      if (env.EXPOSE_DEV_EMAIL_PREVIEW) issue('EXPOSE_DEV_EMAIL_PREVIEW', 'must be false in production');
      if (env.PAYMENT_PROVIDER === 'sandbox') issue('PAYMENT_PROVIDER', 'the sandbox provider cannot be used in production');
      if (env.PAYSTACK_SECRET_KEY?.startsWith('sk_test_')) {
        // Allowed (staging), but worth knowing about.
      }
      if (env.COOKIE_SECURE === false) issue('COOKIE_SECURE', 'must not be false in production');
      if (env.MAIL_TRANSPORT === 'log') issue('MAIL_TRANSPORT', 'use smtp in production so password resets are delivered');
    }
  })
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
    SWAGGER_ENABLED: env.SWAGGER_ENABLED ?? env.NODE_ENV !== 'production',
  }));

/** Blank values (`KEY=`) mean "not set", so optional settings fall back to their defaults. */
export const envSchema = z.preprocess(
  (src) => (src && typeof src === 'object' ? Object.fromEntries(Object.entries(src).filter(([, v]) => v !== '' && v !== undefined)) : src),
  schema,
);

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || '(root)'}: ${i.message}`);
    throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
  }
  return parsed.data;
}
