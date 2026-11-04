# Taweh Shops API

NestJS + Prisma + PostgreSQL backend for the Taweh Shops marketplace.

Full technical documentation — architecture, database, auth, endpoints, payments, security, testing, configuration and deployment — is in [`../BACKEND_ARCHITECTURE.md`](../BACKEND_ARCHITECTURE.md).

```bash
npm install
cp .env.example .env        # set JWT_ACCESS_SECRET, TOKEN_PEPPER, SANDBOX_WEBHOOK_SECRET
npm run db:local            # optional: local PostgreSQL on :5433 (separate terminal)
npm run db:migrate && npm run db:seed
npm run start:dev           # http://localhost:3000 — Swagger UI at /api/docs
npm test                    # unit + integration tests (starts its own PostgreSQL)
```
