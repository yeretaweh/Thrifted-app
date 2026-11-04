import { loadEnv } from './env';

const base = {
  DATABASE_URL: 'postgresql://USER:PASSWORD@localhost:5432/db',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  TOKEN_PEPPER: 'y'.repeat(32),
  SANDBOX_WEBHOOK_SECRET: 'z'.repeat(16),
};

describe('environment validation', () => {
  it('applies defaults and parses lists and booleans', () => {
    const env = loadEnv({ ...base, CORS_ORIGINS: 'http://a.test, http://b.test', REQUIRE_EMAIL_VERIFICATION: 'true', COOKIE_SECURE: '' });
    expect(env).toMatchObject({ NODE_ENV: 'development', PORT: 3000, CORS_ORIGINS: ['http://a.test', 'http://b.test'], REQUIRE_EMAIL_VERIFICATION: true, COOKIE_SECURE: false, SWAGGER_ENABLED: true });
  });

  it('refuses to start with missing or weak secrets', () => {
    expect(() => loadEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
    expect(() => loadEnv({ ...base, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });

  it('requires provider credentials for the selected provider', () => {
    expect(() => loadEnv({ ...base, PAYMENT_PROVIDER: 'paystack' })).toThrow(/PAYSTACK_SECRET_KEY/);
    expect(loadEnv({ ...base, PAYMENT_PROVIDER: 'paystack', PAYSTACK_SECRET_KEY: 'sk_test_placeholder' }).PAYMENT_PROVIDER).toBe('paystack');
    expect(() => loadEnv({ ...base, MAIL_TRANSPORT: 'smtp' })).toThrow(/SMTP_HOST/);
  });

  it('enforces safe production settings', () => {
    const prod = { ...base, NODE_ENV: 'production', PAYMENT_PROVIDER: 'paystack', PAYSTACK_SECRET_KEY: 'sk_test_placeholder', MAIL_TRANSPORT: 'smtp', SMTP_HOST: 'smtp.test' };
    const env = loadEnv(prod);
    expect(env).toMatchObject({ COOKIE_SECURE: true, SWAGGER_ENABLED: false });
    expect(() => loadEnv({ ...prod, PAYMENT_PROVIDER: 'sandbox' })).toThrow(/sandbox/);
    expect(() => loadEnv({ ...prod, EXPOSE_DEV_EMAIL_PREVIEW: 'true' })).toThrow(/EXPOSE_DEV_EMAIL_PREVIEW/);
    expect(() => loadEnv({ ...prod, COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
    expect(() => loadEnv({ ...prod, MAIL_TRANSPORT: 'log' })).toThrow(/MAIL_TRANSPORT/);
  });
});
