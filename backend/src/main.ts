import 'reflect-metadata';
import { existsSync } from 'node:fs';

// Load backend/.env in development; in production the platform injects variables.
if (existsSync('.env') && process.env.NODE_ENV !== 'production') process.loadEnvFile('.env');

async function main(): Promise<void> {
  // Imported after .env is loaded: modules validate the environment on import.
  const { NestFactory } = await import('@nestjs/core');
  const { AppModule } = await import('./app.module');
  const { configureApp } = await import('./bootstrap');
  const app = await NestFactory.create<import('@nestjs/platform-express').NestExpressApplication>(AppModule, { rawBody: true, bufferLogs: true, bodyParser: false });
  configureApp(app, AppModule.env);
  await app.listen(AppModule.env.PORT, '0.0.0.0');
  app.get((await import('nestjs-pino')).Logger).log(`API listening on :${AppModule.env.PORT} (docs: /api/docs)`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
