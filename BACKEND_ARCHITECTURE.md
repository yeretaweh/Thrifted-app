# Taweh Shops — Backend Architecture

This document describes the backend **as it is implemented** in `backend/`: what it does, how it is built, and how the Angular storefront uses it. Every endpoint, table and rule described here exists in the code and is covered by the test suite unless stated otherwise in §18 (Future improvements / known limitations).

---

## Contents

1. [Backend overview](#1-backend-overview)
2. [Technology stack](#2-technology-stack)
3. [Backend architecture](#3-backend-architecture)
4. [Project structure](#4-project-structure)
5. [Database architecture](#5-database-architecture)
6. [Authentication and authorization](#6-authentication-and-authorization)
7. [API implementation](#7-api-implementation)
8. [Product management](#8-product-management)
9. [Cart and checkout](#9-cart-and-checkout)
10. [Payment architecture](#10-payment-architecture)
11. [Messaging system (and notifications)](#11-messaging-system-and-notifications)
12. [Security implementation](#12-security-implementation)
13. [Testing](#13-testing)
14. [Environment configuration](#14-environment-configuration)
15. [Running the backend locally](#15-running-the-backend-locally)
16. [Database setup and migrations](#16-database-setup-and-migrations)
17. [Deployment guide](#17-deployment-guide)
18. [Future improvements and known limitations](#18-future-improvements-and-known-limitations)
19. [Appendix: how the storefront uses the API](#19-appendix-how-the-storefront-uses-the-api)

---

## 1. Backend overview

Before this work the storefront was a self-contained Angular app: accounts (client-side PBKDF2), the 252-listing catalogue, stock, bags, orders, messages, notifications and seller listings all lived in `localStorage`, and checkout marked orders as "paid" in the browser after collecting raw card numbers.

The backend replaces all of that with a server that is the single source of truth:

| Capability | What the backend does |
| --- | --- |
| Accounts | Buyer, seller and admin accounts; Argon2id passwords; short-lived JWT access tokens + rotating httpOnly refresh cookie; email verification; password reset by emailed code. |
| Catalogue | Listings with categories/subcategories, per-option stock (sizes, storage tiers…), colours, specs, images; seller CRUD with ownership checks; admin moderation. |
| Search | SQL search with relevance ranking, 10 filters, 8 sort orders, collections, facets and pagination. |
| Shopping | Server-side bag and wishlist (guest bags merge on sign-in), promo codes, delivery options, server-computed totals. |
| Orders | Transactional checkout with atomic stock reservation, per-seller shipments with a strict status machine, cancellation with restock and refund. |
| Payments | Provider abstraction with a real **Paystack** integration and a local **sandbox** gateway; signed, idempotent webhooks; amount verification; late/duplicate payment handling; refunds; reservation expiry. |
| Messaging | Buyer ↔ shop conversations (optionally about a product), read receipts, Socket.IO push. |
| Notifications | In-app notifications with preferences, live push, and email for important events. |
| Dashboards | Seller sales/stock dashboard; buyer orders/tracking; admin console (users, moderation, orders, transactions, reports, promotions, audit log). |

```
 Browser (Angular SPA)                      backend/ (NestJS)                         Infrastructure
┌──────────────────────┐   /api/v1 (JSON)   ┌──────────────────────────────┐   SQL    ┌──────────────┐
│ services/*.service.ts├───────────────────►│ Guards → Pipes → Controllers │─────────►│ PostgreSQL   │
│ core/api.ts (HTTP)   │◄───────────────────┤ Services (business rules)    │  Prisma  │ 33 tables    │
│ core/realtime.ts     │   /realtime (WS)   │ Socket.IO gateway            │          └──────────────┘
└──────────┬───────────┘◄───────────────────┤ Scheduler (reservation sweep)│   HTTPS  ┌──────────────┐
           │ redirect                        │ Payment gateway adapter ─────┼─────────►│ Paystack API │
           ▼                                 │ Mailer (SMTP) / local files  │◄─────────┤ (webhooks)   │
 Hosted payment page (Paystack or sandbox)   └──────────────────────────────┘          └──────────────┘
```

---

## 2. Technology stack

| Layer | Choice | Why |
| --- | --- | --- |
| Runtime | **Node.js 22**, **TypeScript 5.9** | Same language and TypeScript version as the Angular frontend; shared mental model and tooling. |
| Framework | **NestJS 11** (Express adapter) | Modules, dependency injection, guards, pipes and interceptors mirror Angular's architecture, which keeps the codebase familiar to the existing team. First-class Swagger, WebSocket and scheduling support. |
| Database | **PostgreSQL** (tested on 18.6) | Relational integrity, CHECK constraints, row locks (`SELECT … FOR UPDATE`), partial unique indexes, `pg_trgm` for search. |
| ORM / migrations | **Prisma 6** | Type-safe queries generated from one schema file, versioned SQL migrations, interactive transactions. Raw parameterised SQL (`Prisma.sql`) where SQL is clearer (search, facets, stock). |
| Validation | **class-validator / class-transformer** (DTOs), **zod 4** (environment) | DTO decorators double as OpenAPI metadata; zod gives a single, strict schema for configuration. |
| Auth | **@nestjs/jwt** (HS256), **argon2** (argon2id) | Argon2id is the OWASP-recommended password hash. |
| Realtime | **Socket.IO 4** via `@nestjs/websockets` | Reconnection, rooms and fallbacks out of the box. |
| Payments | **Paystack** REST API (+ built-in sandbox) | Paystack supports cards and Ghanaian Mobile Money (MTN, Telecel, AirtelTigo) through one hosted checkout, in GHS. |
| Images | **sharp** (libvips) + **multer** | Decode/re-encode every upload to WebP, strip EXIF, generate three sizes. |
| Email | **nodemailer 10** | SMTP to any provider; a `log` transport for development. |
| Security middleware | **helmet**, **@nestjs/throttler**, CORS allow-list, **cookie-parser** | Secure headers, per-IP rate limits, origin control. |
| Logging | **pino** via `nestjs-pino` | Structured JSON logs with request IDs and secret redaction. |
| Docs | **@nestjs/swagger** | OpenAPI 3 document generated from controllers and DTOs. |
| Tests | **Jest 29**, **Supertest**, **socket.io-client**, **embedded-postgres** | Real PostgreSQL in tests without Docker or root (the dev machine had neither). |

**Version policy.** At the time of writing, npm's latest majors were Nest 12, Prisma 7/8-rc and TypeScript 7. We pinned the latest releases of the previous, well-established majors (Nest 11.2, Prisma 6.19, TypeScript 5.9 to match the frontend), and upgraded the packages where `npm audit` reported real advisories (nodemailer 7→10, zod 3→4) or forced patched transitive versions with npm `overrides` (multer ≥ 2.5, deepmerge-ts ≥ 8). `npm audit --omit=dev` reports **0 vulnerabilities**.

---

## 3. Backend architecture

### 3.1 Request pipeline

Every HTTP request flows through the same layers:

```
helmet (security headers) → CORS allow-list → cookie-parser → JSON/urlencoded body parser (raw body kept for webhooks)
  → ThrottlerGuard (per-IP rate limit)
  → JwtAuthGuard (global; every route needs a valid access token unless @Public())
  → RolesGuard (@Roles('buyer' | 'seller' | 'admin'))
  → ValidationPipe (whitelist + forbidNonWhitelisted + transform)
  → Controller → Service(s) → PrismaService / gateways
  → ResponseInterceptor ({ data } / { data, meta })     ↘ AllExceptionsFilter ({ error: {…} })
```

`JwtAuthGuard` re-reads the user row on each request (one primary-key lookup) so suspensions, role changes and password resets take effect immediately — the role in the token is never trusted.

### 3.2 Modules

```
AppModule
├── ConfigModule (global)       validated environment (ENV token)
├── PrismaModule (global)       PrismaService
├── AuthCoreModule (global)     JwtAuthGuard, RolesGuard, PasswordService
├── MailModule, AuditModule, RealtimeModule, NotificationsModule, UploadsModule, PricingModule, CatalogModule (global services)
├── AuthModule                  /auth
├── UsersModule                 /users/me
├── SellersModule               /sellers
├── CartModule                  /cart
├── WishlistModule              /wishlist
├── CommerceModule              /checkout, /orders, /sellers/me/orders, /payments  (+ ReservationsJob)
├── ReviewsModule               /products/:id/reviews, /reviews
├── MessagingModule             /conversations
├── ReportsModule               /reports
└── AdminModule                 /admin
```

Cross-cutting services (notifications, realtime, mail, audit, pricing, catalogue) are global providers so feature modules can use them without import cycles. Orders and payments live in one `CommerceModule` because their state machines call each other (a payment confirms an order; cancelling an order refunds a payment). Inside it the dependency direction is one-way:

```
CheckoutService ─► PaymentsService ─► OrderLifecycleService ─► PaymentGateway (Paystack | Sandbox)
OrdersService   ─────────────────────► OrderLifecycleService
ReservationsJob ─► PaymentsService, OrderLifecycleService
```

### 3.3 How modules communicate

* **Synchronously** through injected services, inside one database transaction where consistency matters (checkout, payment confirmation, cancellation, review aggregates).
* **After commit** through `NotificationsService.notify()` (stores the notification, pushes it over the socket, optionally emails) and `RealtimeGateway.emitToUser()` (e.g. `order:updated`). These never run inside a transaction, so a slow mail server can't hold row locks.
* **On a schedule** via `@nestjs/schedule`: `ReservationsJob` runs every minute.

---

## 4. Project structure

```
backend/
├── package.json, tsconfig*.json, nest-cli.json, jest.config.js
├── Dockerfile, docker-compose.yml, .dockerignore
├── .env.example                      every variable, documented, no secrets
├── prisma/
│   ├── schema.prisma                 33 models, 20 enums
│   ├── migrations/20261104000000_init/migration.sql   (+ CHECK constraints, partial index)
│   ├── seed.ts                       idempotent seed (reference data; demo data outside production)
│   └── seed-data/
│       ├── catalog.json              252 listings, 12 shops, 588 reviews (exported from the old frontend data)
│       └── storefront-source/        the original frontend TS data files, kept for reference only (not compiled)
├── scripts/local-db.mjs              runs a real PostgreSQL locally (embedded binaries)
├── src/
│   ├── main.ts, bootstrap.ts, app.module.ts
│   ├── config/        env.ts (zod schema + production rules), config.module.ts
│   ├── prisma/        prisma.service.ts, prisma.module.ts
│   ├── common/        decorators, guards/, http-exception.filter, response.interceptor,
│   │                  errors, pagination, money, enums, ids, crypto, text, validation (+ common.spec.ts)
│   └── modules/
│       ├── auth/            controller, service, tokens.service, password.service, dto/
│       ├── users/           profile, email change, avatar, addresses, preferences
│       ├── sellers/         shop directory, my shop, dashboard
│       ├── catalog/         products (CRUD), search (SQL), categories, taxonomy, mapper
│       ├── uploads/         storage (local disk), images (sharp), multer config
│       ├── cart/  wishlist/  pricing/ (promotions, delivery, money maths)
│       ├── orders/          checkout, orders, lifecycle, inventory, mapper, reservations job, commerce.module
│       ├── payments/        payments.service, controller (webhooks, sandbox page), providers/ (paystack, sandbox)
│       ├── reviews/  messaging/  notifications/  realtime/  reports/  admin/  audit/  mail/  health/
└── test/
    ├── utils/  global-setup.mjs (embedded PostgreSQL + migrate + seed), env.ts, harness.ts (factories)
    └── auth | catalog | checkout | payments | messaging | admin | database | rate-limit  .e2e-spec.ts
```

Conventions: one folder per domain; controllers are thin (validation + delegation); services own business rules; mappers (`*.mapper.ts`) turn database rows into API shapes so internal columns (hashes, `*Minor` integers, search documents) never leak.

---

## 5. Database architecture

### 5.1 Conventions

* **Money** is stored as integer **pesewas** (`priceMinor`, `totalMinor` …). The API speaks cedis (`price: 4200.5`). All arithmetic happens on integers in `PricingService`.
* **Enums** are snake_case in the database (`out_for_delivery`) and kebab-case in the API (`out-for-delivery`), converted only at the boundary (`common/enums.ts`).
* **Snapshots**: order lines copy the title, brand, image, option label and unit price; orders copy the delivery address. Editing a listing or address never rewrites purchase history.
* **IDs**: UUIDs for users, orders, payments, etc.; human-readable slugs for products (`iphone-15-128gb`) and shops (`sole-revival`) because they appear in URLs; orders also have a public number (`TW-26K7Q2M9XA`).

### 5.2 Tables (33)

| Group | Tables | Notes |
| --- | --- | --- |
| Identity | `User`, `BuyerProfile`, `SellerProfile`, `Address`, `RefreshToken`, `OneTimeToken` | Role, status, notification preferences and `tokenVersion` live on `User`. One shop per seller account (`SellerProfile.userId` unique). |
| Catalogue | `Category`, `Product`, `ProductImage`, `ProductVariant`, `ProductColor`, `ProductSpec`, `ProductSubcategory` | Stock is per **variant** (size or option). `Product.totalStock` is denormalised for filtering/sorting and recomputed in the same transaction as any variant change. |
| Shopping | `Cart`, `CartItem`, `WishlistItem`, `Promotion`, `PromotionRedemption`, `ShippingMethod` | One cart per user; a line is unique per (variant, colour). |
| Orders | `Order`, `OrderItem`, `Shipment`, `ShipmentEvent` | One shipment per seller per order; every status change is an event row (tracking timeline). |
| Payments | `Payment`, `PaymentEvent`, `Refund`, `SandboxTransaction` | `Payment` = one attempt (unique `reference`). `PaymentEvent` = one webhook delivery (unique `eventKey`). `SandboxTransaction` is the sandbox gateway's *own* ledger, deliberately separate from ours. |
| Community | `Review`, `Conversation`, `Message`, `Notification` | |
| Administration | `Report`, `AuditLog` | |

### 5.3 Core relationships

```mermaid
erDiagram
  User ||--o| SellerProfile : "owns (seller)"
  User ||--o| BuyerProfile : "has (buyer)"
  User ||--o{ Address : has
  User ||--o| Cart : has
  User ||--o{ WishlistItem : saves
  User ||--o{ Order : places
  SellerProfile ||--o{ Product : lists
  Category ||--o{ Product : "categorises"
  Category ||--o{ Category : "parent of"
  Product ||--o{ ProductVariant : "options + stock"
  Product ||--o{ ProductImage : has
  Product ||--o{ ProductColor : has
  Product ||--o{ ProductSpec : has
  Cart ||--o{ CartItem : contains
  CartItem }o--|| ProductVariant : "for"
  Order ||--o{ Shipment : "split by seller"
  Shipment ||--o{ OrderItem : ships
  Shipment ||--o{ ShipmentEvent : timeline
  Order ||--o{ Payment : "attempts"
  Payment ||--o{ Refund : has
  Order ||--o| PromotionRedemption : uses
  Product ||--o{ Review : receives
  User ||--o{ Conversation : "buyer side"
  SellerProfile ||--o{ Conversation : "shop side"
  Conversation ||--o{ Message : contains
  User ||--o{ Notification : receives
```

Examples from the brief, as implemented: a seller owns many products (`SellerProfile 1–n Product`); a product belongs to one category and one seller (`Product.categoryId`, `Product.sellerId`, both `onDelete: Restrict`); a buyer has many orders; an order contains many products (via `OrderItem`, grouped into per-seller `Shipment`s); buyers and shops take part in many conversations; a conversation has many messages.

### 5.4 Constraints and indexes

Declared in Prisma: primary/foreign keys with explicit `onDelete` behaviour (cascade for private data like addresses and tokens, restrict for anything with history like products referenced by orders), unique constraints (`User.email`, `Payment.reference`, `PaymentEvent.eventKey`, `Order.number`, `(buyerId, idempotencyKey)`, `(productId, label)` on variants, `(productId, userId)` on reviews, `Conversation.threadKey` …), and composite indexes for every hot query (`Product(status, department, categoryId)`, `Order(buyerId, createdAt)`, `Notification(userId, createdAt)` …). The search document has a trigram GIN index (`pg_trgm`).

Added in migration SQL because Prisma can't express them:

```sql
CHECK ("stock" >= 0)                                   -- ProductVariant: stock can never go negative
CHECK ("totalStock" >= 0), CHECK ("priceMinor" > 0)    -- Product
CHECK ("compareAtMinor" IS NULL OR "compareAtMinor" > "priceMinor")
CHECK ("quantity" > 0)                                 -- CartItem, OrderItem
CHECK (subtotal/discount/shipping/total >= 0)          -- Order
CHECK ("amountMinor" > 0)                              -- Payment
CHECK ("rating" BETWEEN 1 AND 5)                       -- Review
CHECK ("value" > 0 AND ("type" <> 'percent' OR "value" <= 100))   -- Promotion
CREATE UNIQUE INDEX ... ON "Address" ("userId") WHERE "isDefault"  -- one default address per user
```

These are the last line of defence: even a bug in application code cannot oversell stock or store an out-of-range rating. `test/database.e2e-spec.ts` verifies each one against the real database.

### 5.5 Migrations

One migration, `prisma/migrations/20261104000000_init`, generated with `prisma migrate diff` from the schema and extended with the SQL above. `prisma migrate diff` against a migrated database reports no drift. See §16 for the workflow.

---

## 6. Authentication and authorization

### 6.1 Flows

| Flow | Endpoint | Behaviour |
| --- | --- | --- |
| Register | `POST /auth/register` | Buyer or seller (sellers must send `shop`; admins cannot self-register). Email lower-cased; password ≥ 8 chars with a letter and a digit; Ghanaian phone format. Creates `BuyerProfile` or `SellerProfile` (unique slug). Sends a verification email. Returns `{ user, accessToken, expiresIn }` and sets the refresh cookie. |
| Login | `POST /auth/login` | Argon2id verify. Unknown email burns a dummy verify so timing doesn't reveal which emails exist; both cases return the same `INVALID_CREDENTIALS`. Suspended → 403. `remember` controls cookie persistence. |
| Refresh | `POST /auth/refresh` | Uses the httpOnly cookie only. **Rotates** the token every time. |
| Logout | `POST /auth/logout` | Revokes this refresh token and clears the cookie. |
| Logout everywhere | `POST /auth/logout-all` | Bumps `tokenVersion` (kills all access tokens), revokes all refresh tokens, disconnects sockets. |
| Forgot password | `POST /auth/forgot-password` | Always `202 { sent: true }`. If the account exists, emails a 6-digit code valid for 15 minutes; earlier codes are invalidated. |
| Reset password | `POST /auth/reset-password` | Max 5 attempts per code; constant-time comparison; single-use (conditional update so two concurrent requests can't both use it). Signs out every device and marks the email verified. |
| Change password | `POST /auth/change-password` | Requires the current password; signs out all other devices; returns fresh tokens for this one. |
| Verify email | `POST /auth/verify-email` | Token from the emailed link (`/verify-email?token=…`), 48 h, single use. `POST /auth/resend-verification` issues a new one. |

### 6.2 Tokens

| Token | Format & lifetime | Where it lives | Revocation |
| --- | --- | --- | --- |
| Access | JWT HS256 `{ sub, ver, role }`, 15 min (`JWT_ACCESS_TTL_SECONDS`) | Frontend memory only (never `localStorage`) | `ver` must equal `User.tokenVersion`, checked on every request |
| Refresh | 48 random bytes, stored as SHA-256 hash; 30 days ("keep me signed in") or 12 h | `taweh_rt` cookie: `HttpOnly; SameSite=Strict; Secure` (production); `Path=/api/v1/auth` | Row revoked; whole family revoked on reuse |
| Reset code / verify token | 6 digits / 32 random bytes; stored as HMAC-SHA256 with `TOKEN_PEPPER` | Email only | Consumed on use; attempts counted |

**Rotation and reuse detection.** Each sign-in starts a token *family*. A refresh atomically marks the current row revoked (`UPDATE … WHERE revokedAt IS NULL`) and issues a successor. If a revoked token is presented again more than 15 s later, it has leaked: the entire family is revoked (`REFRESH_REUSED`) and the user must sign in again. Within 15 s it is treated as a benign race between two tabs (`REFRESH_RACE`); the frontend retries once, because the browser already holds the newer cookie.

**CSRF.** The cookie is `SameSite=Strict` and scoped to `/api/v1/auth`, so browsers never send it cross-site. The refresh and logout endpoints additionally reject requests whose `Origin` isn't an allowed storefront origin. All other endpoints use bearer tokens, which browsers never attach automatically.

### 6.3 Roles and permissions

| Capability | Guest | Buyer | Seller | Admin |
| --- | :-: | :-: | :-: | :-: |
| Browse, search, view shops and reviews | ✓ | ✓ | ✓ | ✓ |
| Bag, checkout, orders, payments | – (device bag only) | ✓ | – | – |
| Wishlist on account | – (device only) | ✓ | ✓ | ✓ |
| Review a purchased product | – | ✓ (verified purchase only) | – | delete only |
| Start a conversation with a shop | – | ✓ | – | – |
| Reply in own conversations | – | ✓ | ✓ (own shop) | – |
| Create/edit/pause/delete listings, upload photos | – | – | ✓ (own) | edit/moderate any |
| View & fulfil orders | – | own | own shop's lines only | all |
| Seller dashboard | – | – | own shop | – |
| Report content | – | ✓ | ✓ | ✓ |
| Admin console (`/admin/*`) | – | – | – | ✓ |

Enforcement happens in three places: `@Roles()` on controllers, ownership checks in services (`ProductsService.canManage`, queries scoped by `buyerId` / `sellerId`), and query scoping so other users' records are simply not found (**404, not 403**, so IDs can't be probed). Examples: a seller's view of an order (`toSellerOrderDto`) contains only their own lines and shipment — never other sellers' items, the buyer's email, or the order total.

---

## 7. API implementation

### 7.1 Conventions

* **Base URL / versioning:** `/api/v1/…` (URI versioning; a future `/api/v2` can coexist).
* **Success:** `{ "data": … }`; paginated lists add `"meta": { page, limit, total, totalPages, hasNext, … }`.
* **Errors:** always `{ "error": { "status", "code", "message", "details"?, "requestId" } }`. `code` is stable and machine-readable (`INSUFFICIENT_STOCK`, `TOKEN_EXPIRED`, `PRICE_CHANGED` …); `message` is safe to show users. Validation failures list fields: `"details": [{ "field": "address.phone", "message": "…" }]`. Unexpected errors return a generic 500 and are logged with the request id; SQL, stack traces and provider messages never reach clients.
* **Status codes:** 200/201/202/204 success; 400 validation; 401 not signed in / token problems; 403 role or suspension; 404 not found *or not yours*; 409 state conflicts (already cancelled, price changed, duplicate); 413 too large; 422 business rule (out of stock, empty bag); 429 rate limited; 502 payment provider failure; 503 database down.
* **Docs:** Swagger UI at `/api/docs`, OpenAPI JSON at `/api/docs/openapi.json` (enabled outside production by default).

### 7.2 Endpoints (111 operations)

Auth column: **P** public · **U** any signed-in user · **B** buyer · **S** seller · **A** admin. Paths are relative to `/api/v1`.

**Auth & account**

| Method | Path | Auth | Purpose |
| --- | --- | :-: | --- |
| POST | `/auth/register` | P | Create buyer/seller account, start session |
| POST | `/auth/login` | P | Sign in |
| POST | `/auth/refresh` | cookie | Rotate refresh cookie, new access token |
| POST | `/auth/logout` · `/auth/logout-all` | cookie · U | Sign out this device · every device |
| GET | `/auth/me` | U | Current account |
| POST | `/auth/forgot-password` · `/auth/reset-password` | P | Reset by emailed code |
| POST | `/auth/change-password` | U | Change password |
| POST | `/auth/verify-email` · `/auth/resend-verification` | P · U | Email verification |
| GET/PATCH | `/users/me` | U | Profile (name, phone) |
| PATCH | `/users/me/email` | U | Change email (password required; re-verify) |
| PUT/DELETE | `/users/me/avatar` | U | Upload/remove profile photo (multipart) |
| PATCH | `/users/me/notifications` · `/users/me/preferences` | U | Notification switches · shopping preferences |
| GET/POST | `/users/me/addresses` | U | List/add delivery addresses (max 10) |
| PATCH/DELETE | `/users/me/addresses/:id` | U | Edit/delete own address |
| POST | `/users/me/addresses/:id/default` | U | Make default |

**Catalogue**

| Method | Path | Auth | Purpose |
| --- | --- | :-: | --- |
| GET | `/products` | P | Search/browse with filters, sort, facets, pagination (§8.5) |
| GET | `/products/catalog` | P | Snapshot of live listings (ETag, ≤ 2,000) |
| GET | `/products/suggest?q=` | P | Search-as-you-type: products, categories, brands |
| GET | `/products/:id` · `/products/:id/related` | P | One listing (non-live only for owner/admin) · similar items |
| POST | `/products` | S | Create listing |
| PATCH | `/products/:id` | S/A | Edit (owner or admin) |
| POST | `/products/:id/status` | S/A | Pause / re-activate |
| DELETE | `/products/:id` | S/A | Delete, or archive if it has orders |
| POST | `/uploads/product-images` | S | Upload up to 8 photos → storage keys |
| GET | `/categories` | P | Department → category → subcategory tree |
| GET | `/products/:id/reviews` | P | Reviews + `meta.summary` (average, distribution) |
| GET | `/products/:id/reviews/eligibility` | U | Can I review this? |
| POST | `/products/:id/reviews` | B | Review (verified purchase, once) |
| PATCH/DELETE | `/reviews/:id` | B · B/A | Edit own · delete own (or admin) |
| GET | `/sellers` · `/sellers/:id` | P | Shop directory · shop |
| GET/PATCH | `/sellers/me/profile` | S | My shop profile |
| GET | `/sellers/me/dashboard` | S | Revenue, units, 30-day sales, pipeline, stock health, top products |
| GET | `/sellers/me/products` · `/sellers/me/low-stock` · `/sellers/me/reviews` | S | My listings (incl. paused/draft) · low stock · latest reviews |

**Shopping, orders and payments**

| Method | Path | Auth | Purpose |
| --- | --- | :-: | --- |
| GET/DELETE | `/cart` | B | My bag (live prices, problems, promo) · empty it |
| POST | `/cart/items` | B | Add (size/option + colour) |
| PATCH/DELETE | `/cart/items/:id` | B | Change quantity (clamped) · remove |
| POST | `/cart/merge` · `/cart/fix` | B | Merge guest bag · trim to available stock |
| POST/DELETE | `/cart/promo` | B | Apply · remove promo code |
| GET | `/wishlist` · `/wishlist/ids` | U | Saved items |
| PUT/DELETE | `/wishlist/:productId` | U | Save · unsave (idempotent) |
| POST | `/wishlist/merge` | U | Merge guest wishlist |
| GET | `/shipping/methods?region=` | P | Delivery options and availability |
| POST | `/checkout/quote` | B | Server-computed totals for a delivery option/region |
| POST | `/orders` | B | Place order (idempotent) |
| GET | `/orders` · `/orders/:number` | B | My orders · one order |
| POST | `/orders/:number/cancel` | B | Cancel before dispatch |
| POST | `/payments/orders/:number/initialize` | B | Start/retry payment → hosted checkout URL |
| GET | `/payments/verify/:reference` | B | Re-check payment with provider after redirect |
| POST | `/payments/webhooks/paystack` | P (signed) | Paystack webhook |
| POST | `/payments/webhooks/sandbox` | P (signed) | Sandbox webhook |
| GET/POST | `/payments/sandbox/checkout/:reference` | P | Sandbox hosted page (dev only, hidden from docs) |
| GET | `/sellers/me/orders` · `/sellers/me/orders/:number` | S | Orders with my items (my lines only) |
| POST | `/sellers/me/orders/:number/advance` | S | Next shipment status (+ tracking number) |

**Messaging, notifications, reports, admin, health**

| Method | Path | Auth | Purpose |
| --- | --- | :-: | --- |
| GET/POST | `/conversations` | B/S · B | My threads · message a shop (find-or-create) |
| GET | `/conversations/find` · `/conversations/unread-count` | B · B/S | Existing thread · unread threads |
| GET | `/conversations/:id?before=` | B/S | History (participants only) |
| POST | `/conversations/:id/messages` · `/conversations/:id/read` | B/S | Send · mark read |
| GET/DELETE | `/notifications` | U | List (meta.unread) · clear |
| GET | `/notifications/unread-count` | U | |
| POST | `/notifications/:id/read` · `/notifications/read-all` | U | Mark read (optionally by link) |
| POST | `/reports` · GET `/reports/mine` | U | Report listing/shop/user/order/message · my reports |
| GET | `/admin/overview` | A | GMV, orders, listings, pending payments, open reports, failed refunds |
| GET · PATCH | `/admin/users` · `/admin/users/:id/status` | A | Search users · suspend/reactivate |
| PATCH | `/admin/sellers/:id/verification` | A | Verify shop |
| GET · POST | `/admin/products` · `/admin/products/:id/moderate` | A | Listings · remove/restore |
| GET | `/admin/orders` · `/admin/orders/:number` | A | Orders · detail with payments and refunds |
| POST | `/admin/orders/:number/cancel` · `/admin/orders/:number/refund` | A | Cancel & refund · retry failed refunds |
| GET | `/admin/payments` · `/admin/payment-events` | A | Transactions (meta.totals) · webhook log |
| GET · PATCH | `/admin/reports` · `/admin/reports/:id` | A | Reports queue · review/resolve/dismiss |
| POST/PATCH/DELETE | `/admin/categories(/:id)` | A | Manage categories (in-use ones can only be deactivated) |
| GET/POST/PATCH | `/admin/promotions(/:id)` | A | Manage promo codes |
| GET | `/admin/audit-logs` | A | Audit trail |
| GET | `/health/live` · `/health/ready` | P | Liveness · readiness (DB check, 503 if down) |

### 7.3 Examples

```bash
# Sign in (stores the refresh cookie in cookies.txt)
curl -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"email":"ama@example.com","password":"DemoPassword123"}' http://localhost:3000/api/v1/auth/login
# → 200 { "data": { "user": { "id": "…", "role": "buyer", … }, "accessToken": "eyJ…", "expiresIn": 900 } }

TOKEN=eyJ…
curl 'http://localhost:3000/api/v1/products?dept=tech&sub=iphones&conditions=like-new,excellent&maxPrice=9000&sort=price-asc&limit=2'
# → { "data": [ { "id": "iphone-11-white", "price": 4200, "sizes": [{ "label": "64GB", "stock": 2 }, …], … } ],
#     "meta": { "page": 1, "limit": 2, "total": 2, "totalPages": 1, "hasNext": false, "scopeTotal": 7,
#               "sort": "price-asc", "facets": { "brands": [{ "value": "Apple", "label": "Apple", "count": 2 }], "priceRange": {…}, … } } }
#   (actual response from the seeded demo data: iphone-11-white GH₵4,200, iphone-13-pro-sierra-blue GH₵8,500)

curl -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"productId":"iphone-15-128gb","size":"128GB","color":"Blue","qty":1}' http://localhost:3000/api/v1/cart/items

curl -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{
  "addressId": "<saved address uuid>", "shippingMethod": "standard", "paymentMethod": "momo",
  "idempotencyKey": "7d5a3f8e-1c1b-4c0e-9a8f-1f2e3d4c5b6a", "expectedTotal": 11500 }' http://localhost:3000/api/v1/orders
# → 201 { "data": { "order": { "id": "TW-26K7Q2M9XA", "status": "pending-payment", "canPay": true, … },
#                   "payment": { "reference": "TW-26K7Q2M9XA-QW3E8R", "authorizationUrl": "https://checkout.paystack.com/…" } } }

# A business-rule failure
# → 422 { "error": { "status": 422, "code": "INSUFFICIENT_STOCK", "message": "Some items in your bag are no longer available…",
#                    "details": [{ "field": "iphone-15-128gb|128GB", "message": "Only 0 left (you asked for 1)." }], "requestId": "…" } }
```

### 7.4 Realtime events

Socket.IO namespace `/realtime` (path `/socket.io`). Connect with `io('/realtime', { auth: { token: accessToken } })`; invalid tokens receive `auth_error` and are disconnected. Server → client events, each delivered only to the affected user's private room:

| Event | Payload | Sent when |
| --- | --- | --- |
| `notification:new` | notification DTO | Any new notification |
| `message:new` | `{ conversationId, message }` | A message is sent (to the other participant and the sender's other tabs) |
| `conversation:read` | `{ conversationId, side, at }` | A participant reads a thread |
| `order:updated` | `{ id }` | Payment confirmed/failed, shipment advanced, order cancelled |

---

## 8. Product management

### 8.1 Model

A listing (`Product`) has: title, brand, optional `model`, department (`men | women | unisex | tech`), category + subcategories, item `type` (hoodie, watch, sneakers… used by collections), description, material, `era` (vintage), condition (`brand-new | like-new | excellent | good | fair`) with a free-text condition note, price and optional "was" price, size system, option label, **variants** (each with its own stock), colours (validated against a fixed palette; hex resolved server-side), specs, warranty, tags, status, popularity, rating aggregates, timestamps.

Category-specific attributes:

| Category | How it is represented |
| --- | --- |
| Fashion | `sizeSystem` `alpha` (XS–XXL), `waist` (W26–W38), `shoe-men`/`shoe-women` (EU), `one-size`; sizes validated against the system's range; colours; brand; `type` (clothing type); condition; material; era. |
| Electronics | `sizeSystem` `variant` (free-text options such as `128GB`, `16GB/512GB`) with `optionLabel` ("Storage", "Model", "Fits"…) or `one-size`; `model`; `warranty`; specs such as RAM, storage, screen size, processor, battery. |
| Appliances | Same as electronics; specs such as capacity and power. |

Spec labels are normalised to filterable keys (`ram`, `storage`, `screen-size`, `capacity`, `power`, `processor`, `battery`, `model`, `resolution`), so `GET /products?spec=ram:8gb&spec=storage:256gb` works.

### 8.2 Categories

`Category` rows form department → category → subcategory trees (e.g. Tech › Phones & Mobile Devices › iPhones). The same slug may exist in several departments with different names (Women "Shoes, Heels & Sneakers", Men "Shoes & Sneakers"). Listings must use a top-level category of their own department and, where the category has subcategories, at least one valid subcategory. Admins can add, rename, reorder and deactivate categories; categories in use can't be deleted.

### 8.3 Images

1. The seller's browser compresses photos (existing `processImage` util) and posts them as multipart to `POST /uploads/product-images` (max 8, 5 MB each, `image/*` only).
2. The API decodes each with sharp (rejecting non-images, files < 200×200 and decompression bombs > 40 MP), applies EXIF orientation, **strips metadata** (phone photos carry GPS), and writes three WebP renditions: full (≤ 1200×1500), card (600×750), thumb (160×200).
3. Files are stored under `UPLOAD_DIR/products/<sellerId>/<uuid>-{full,card,thumb}.webp` and served at `/uploads/…` with immutable caching and `nosniff`.
4. `POST /products` takes `images: [{ storageKey }]`. Keys must start with the caller's own `products/<sellerId>/` prefix and exist on disk, so nobody can attach someone else's photos or an arbitrary URL. Image URLs are always derived server-side.
5. Deleting a never-ordered listing, or removing a photo during an edit, deletes the files.

Seeded listings keep their original Unsplash / local image URLs (no storage key).

### 8.4 Inventory and lifecycle

* Stock is held per variant. Sellers set **absolute** available stock (`PATCH /products/:id { "stock": { "M": 2 } }`); checkout decrements atomically (§9.3); cancellation and expired reservations increment it back. `Product.totalStock` is recomputed in the same transaction.
* Status: `draft` → `active` ⇄ `paused`; `archived` (deleted but has order history — kept so past orders and reviews stay intact; removed from bags); `removed` (admin moderation — the seller is notified with the reason and cannot re-activate it; an admin "restore" returns it as `paused`).
* Public endpoints only show `active` listings of `active` sellers. Suspending a seller hides their shop and listings at once.
* A price cut notifies everyone who saved the item (respecting their "price drops" preference).

### 8.5 Search

`SearchService` builds parameterised SQL (`Prisma.sql`) in three parts:

1. **Scope** — where the shopper is: status/seller liveness, department, category, subcategory, shop, collection (`new-arrivals` = listed in the last 14 days, `trending` = popularity ≥ 80, `deals`, `flash-deals`, `vintage`, `bags-backpacks`, `watches`, `jewelry`, `gaming`, `shoes`), and free text. Text is split into words; department words ("mens", "ladies", "gadgets") become a department filter that still includes unisex; every other word must match the trigram-indexed search document, with a plural-tolerant stem ("dresses" ↔ "dress"). LIKE wildcards in user input are escaped.
2. **Refinements** — categories, departments, sizes (in stock), colours, brands, conditions, price range, in-stock, on-sale, spec filters.
3. **Ordering** — sold-out items always sink to the bottom, then `featured` (popularity + freshness + rating), `relevance` (per word: title/brand 4, category/type 3, tags 2, anything else 1; 60 % for stem matches), `newest`, `price-asc/desc`, `popular`, `rating`, `discount`.

Facets are computed with one grouped query each; every facet applies all refinements **except its own**, so selecting "Nike" still lists the other brands with counts. The response's `meta` includes `total`, `scopeTotal` (before refinements) and `facets`.

`GET /products/catalog` returns all live listings (capped at 2,000, ETag-cached by Express → `304 Not Modified` on repeat visits). The storefront uses it for instant client-side rails and recommendations while the Shop page and search box use the server endpoints (see §19).

---

## 9. Cart and checkout

### 9.1 Bag

Buyers' bags are stored server-side (`Cart`, `CartItem`). Each `GET /cart` re-reads live prices and stock and flags lines rather than silently changing them (`problem: "sold-out" | "insufficient-stock" | "unavailable"`; quantities of the same option in different colours share one stock pool). Adding enforces stock including what's already bagged. Guests keep a bag in `localStorage`; when a buyer signs in the storefront calls `POST /cart/merge`, which clamps quantities to stock and skips invalid lines. Sellers and admins have no bag.

### 9.2 Pricing (the only place money is calculated)

`PricingService` computes, in pesewas, from database prices:

* **Subtotal** = Σ unit price × quantity.
* **Promotion** (`Promotion`): percent or fixed; optional minimum subtotal, cap, start/end dates, total redemption cap, per-user limit. A stored code that no longer qualifies is dropped from the quote with an explanation instead of failing.
* **Delivery** (`ShippingMethod`): standard GH₵35, 2–4 business days, free when the discounted subtotal ≥ GH₵500; express GH₵60, next day, Greater Accra & Ashanti only; pickup free. Estimates skip Sundays.
* **Total** = subtotal − discount + delivery.

The client never sends prices. `POST /orders` rejects unknown fields (so `"total": 1` is a 400), and accepts an optional `expectedTotal`: if the server's total differs (prices changed since the page loaded), checkout stops with `409 PRICE_CHANGED` instead of charging a different amount.

### 9.3 Placing an order

`CheckoutService.placeOrder` runs one interactive transaction:

```
1. SELECT … FROM "Cart" WHERE userId = $1 FOR UPDATE        -- serialise double-clicks / two tabs
2. Load bag lines with live product, variant, seller status   -- reject unavailable items (422)
3. reserveStock: for each variant (sorted by id to avoid deadlocks)
     UPDATE "ProductVariant" SET stock = stock - q WHERE id = $v AND stock >= q
     → 0 rows = someone else got it → 422 INSUFFICIENT_STOCK with per-line details; whole transaction rolls back
   recompute Product.totalStock
4. Price the order (§9.2); compare with expectedTotal
5. INSERT Order (status: confirmed for cash on delivery, pending_payment + reservationExpiresAt for Mobile Money/card)
   INSERT one Shipment per seller (+ "Order received" event) and the OrderItem snapshots
6. Promotion: UPDATE … SET redemptionCount = redemptionCount + 1 WHERE redemptionCount < maxRedemptions; INSERT redemption
7. Cash on delivery: INSERT Payment(provider: cod, pending)
8. Optionally save the new address; empty the bag
COMMIT → notify (COD) or initialise the online payment (§10) outside the transaction
```

**Idempotency.** Every checkout carries a client-generated `idempotencyKey` (UUID). `(buyerId, idempotencyKey)` is unique: a resubmission returns the existing order (and its open payment link) instead of creating a second one, including when two identical requests race (the loser catches the unique violation and returns the winner's order).

**Concurrency, tested.** Six buyers racing for the last unit: exactly one order succeeds, five get `INSUFFICIENT_STOCK`, stock ends at 0 (`test/checkout.e2e-spec.ts`).

### 9.4 Fulfilment and order states

```
Order:     pending_payment ──(payment confirmed)──► confirmed ──(all shipments delivered)──► completed
                 │  (reservation expired / cancelled)        │ (buyer before dispatch, or admin)
                 └──────────────────► cancelled ◄────────────┘
Shipment:  processing → shipped → out_for_delivery → delivered      (seller, one step at a time; or → cancelled)
Payment status on Order: pending → paid | failed (retryable) | refunded | voided
```

* Sellers only see orders once confirmed (unpaid online orders stay hidden). `POST /sellers/me/orders/:number/advance` moves only their shipment, only to the next step (`409 TRANSITION_INVALID` otherwise), records a tracking number, and notifies the buyer (in-app + email for shipped/delivered).
* When every shipment is delivered the order completes; a cash-on-delivery order is then marked paid and its `cod` payment settled.
* Buyers may cancel while every shipment is still `processing`: stock returns, the promotion redemption is released, sellers are notified, and a paid order is refunded through the gateway. Admins may cancel any undelivered order (stock of already-shipped parts is not returned automatically).

---

## 10. Payment architecture

### 10.1 Providers

```ts
interface PaymentGateway {
  initialize({ reference, amountMinor, currency, email, channels, callbackUrl, metadata }): Promise<{ authorizationUrl }>;
  verify(reference): Promise<{ status, amountMinor, currency, channel, channelDetail, providerTransactionId, paidAt }>;
  refund({ reference, amountMinor }): Promise<{ status: 'pending' | 'processed' }>;
  verifySignature(rawBody, signature): boolean;
  parseWebhook(body): { eventKey, type, reference };
}
```

* **`PaystackGateway`** calls `POST /transaction/initialize`, `GET /transaction/verify/:reference` and `POST /refund` on `https://api.paystack.co` with the secret key, amounts in pesewas, currency GHS, and `channels: ['mobile_money']` or `['card']`. Webhooks are verified with HMAC-SHA512 of the **raw** request body (`x-paystack-signature`) in constant time. Network failures and provider errors become `502` with a generic message; Paystack's own messages are logged, not forwarded. It works with test (`sk_test_…`) and live keys.
* **`SandboxGateway`** (`PAYMENT_PROVIDER=sandbox`, refused in production) is a local stand-in with its own ledger table, a hosted checkout page (`/api/v1/payments/sandbox/checkout/:reference`, clearly labelled "SANDBOX — no real money moves", Approve/Decline), and HMAC-signed webhooks delivered through the same verification code. Development and tests therefore exercise the real verify/webhook/idempotency paths rather than a "pretend it's paid" shortcut.

Adding Flutterwave or a direct MoMo API means one more class implementing the interface; nothing else changes.

### 10.2 Flow

```
Buyer          Storefront                    API                                  Gateway
  │ Place order ─►│ POST /orders ───────────►│ transaction (§9.3), status pending_payment
  │               │                          │ INSERT Payment(reference)  ──initialize──►│
  │               │◄── { authorizationUrl } ─┤                                          │
  │◄─ redirect ───┤ window.location = url                                               │
  │ pays (MoMo prompt / card) ────────────────────────────────────────────────────────►│
  │                                          │◄──── webhook (signed) ─────────────────── │
  │                                          │ verify signature → record PaymentEvent (unique eventKey)
  │                                          │ GET verify(reference) ─────────────────► │ (never trust the payload)
  │                                          │ amount & currency == Payment? → confirm order (row locks)
  │◄─ redirect to /checkout/complete?order=…&reference=… ───────────────────────────── │
  │               │ GET /payments/verify/:ref ►│ (same reconcile path; idempotent)
  │               │◄─ { status, order } ──────┤ notifications + emails to buyer and sellers
```

### 10.3 Guarantees

* **Never paid on the frontend's word.** An order becomes paid only after the server calls the provider's verify API and the amount and currency match the `Payment` row. A mismatch marks the attempt failed (`Amount mismatch`) and leaves the order unpaid.
* **Idempotent webhooks.** Each delivery is inserted into `PaymentEvent` with a unique `eventKey` (`paystack:<event>:<id>`). Duplicates return `200 { duplicate: true }`; a delivery still being processed by another request is also treated as a duplicate (60 s window); one whose processing failed is reprocessed on the provider's retry. Confirmation itself is idempotent under row locks, so even concurrent deliveries confirm once (tested with three simultaneous identical webhooks).
* **Lock order.** Every writer locks the `Order` row before its `Payment` row, so webhook, callback, expiry and cancellation handlers can't deadlock.
* **Failed payments** mark the attempt `failed`/`abandoned` and the order's payment status `failed`; the buyer is notified and can retry (`POST /payments/orders/:number/initialize` creates a new reference) until the reservation expires.
* **Reservation expiry.** `ReservationsJob` runs every minute: unpaid orders past `reservationExpiresAt` (default 30 min) get one last provider check (in case a webhook was missed), then are cancelled, restocked and the buyer notified.
* **Late payment.** If money arrives after expiry, the order is reinstated if the stock can still be reserved; otherwise the payment is refunded automatically.
* **Duplicate payment** (paid twice in two tabs): the second successful payment is refunded automatically.
* **Refunds** are recorded in `Refund` (`pending → processed | failed`; Paystack's `refund.processed`/`refund.failed` webhooks update them). Failed refunds appear on the admin dashboard and can be retried from the admin console.
* **Card data never touches our servers.** The checkout page no longer has card or MoMo number fields; buyers enter them on the provider's page. We store only a display summary (e.g. "Visa ••••4081", "MTN ••••4567").

### 10.4 Cash on delivery

Orders are confirmed immediately with payment status `pending` ("Pay on delivery"); the courier collects cash or MoMo; delivery of the last shipment marks the order paid.

---

## 11. Messaging system (and notifications)

### 11.1 Conversations

* A thread is unique per **(buyer, shop, product or general)** via `Conversation.threadKey`, so "Ask the seller" on the same item always continues the same thread (race-safe upsert).
* Only buyers start threads; the product must belong to that shop. Both sides reply.
* Every query is scoped to the caller: a buyer by `buyerId`, a seller by their shop id. Anyone else gets 404 for read, send and mark-read (tested with other buyers and other sellers).
* Read state is a timestamp per side (`buyerLastReadAt`, `sellerLastReadAt`); unread counts are computed from messages newer than it. Sending a message marks the thread read for the sender.
* History is paginated with `?before=<ISO time>&limit=` (newest 100 by default).
* Bodies are plain text (1–2,000 characters, control characters stripped). They're rendered with Angular interpolation, so markup is inert.
* Sending is rate-limited (30/min; starting threads 20/min).

### 11.2 Realtime

`RealtimeGateway` authenticates each Socket.IO connection with the same `JwtAuthGuard.authenticate()` used for HTTP (token version and suspension included), joins the socket to `user:<id>`, and only ever emits to those rooms; clients can't subscribe to anything themselves. Password changes, resets and suspensions disconnect a user's sockets. The storefront reconnects whenever its access token changes.

### 11.3 Notifications

`NotificationsService.notify(userId, { type, title, body, link, email? })` stores an in-app notification, pushes `notification:new`, and, if the user allows email and an email body is given, sends it. Types: `message`, `order`, `payment`, `shipping`, `price`, `product`, `account`. Preferences (`messages`, `orderUpdates`, `priceDrops`, `promotions`, email/SMS channel) switch types off; product moderation and account/security notices are always delivered.

| Event | Recipient | In-app | Email |
| --- | --- | :-: | :-: |
| New message | other participant | ✓ | – |
| Order confirmed (COD) / payment received | buyer | ✓ | ✓ |
| New order | each seller on the order | ✓ | ✓ |
| Payment failed | buyer | ✓ | – |
| Shipped / out for delivery / delivered | buyer | ✓ | shipped, delivered |
| Order cancelled / expired | buyer (+ sellers if it was confirmed) | ✓ | cancelled |
| Duplicate payment refunded | buyer | ✓ | – |
| Price drop on a saved item | savers | ✓ | – |
| Listing removed/restored by moderators | seller | ✓ | removal |
| Shop verified, report resolved | seller, reporter | ✓ | – |
| Verification link, reset code, password changed | user | – | ✓ |

---

## 12. Security implementation

| Area | Measure |
| --- | --- |
| Passwords | Argon2id (19 MiB, t=2); strength rule; timing-equalised login; same error for unknown email and wrong password. |
| Sessions | 15-min JWT in memory; httpOnly/SameSite=Strict/Secure refresh cookie with rotation, family revocation on reuse, short-lived option; `tokenVersion` revocation; sockets dropped on revocation. |
| One-time secrets | Reset codes and verification tokens stored as HMAC with a server pepper; expiry, attempt limits, single use. |
| Authorization | Global auth guard (deny by default), role guard, ownership checks in services, queries scoped by owner, 404 for others' records, role never taken from the token. |
| Input validation | DTO validation on every body/query/param; unknown fields rejected (mass-assignment protection); strict formats (UUIDs, slugs, order numbers, phone, GPS address, region list); text normalised. |
| SQL injection | Prisma query builder or `Prisma.sql` tagged templates — every value is a bound parameter; LIKE wildcards escaped; tested with injection strings. |
| Uploads | Image-only, size and pixel limits, full decode and WebP re-encode (no user bytes served), EXIF stripped, server-generated keys, path-traversal guard, `nosniff`. |
| Payments | Signed webhooks over raw bytes (constant-time HMAC), server-to-server verification, amount/currency checks, idempotent event log, no card data, sandbox refused in production. |
| Rate limiting | Global per-IP limit (default 300/min); credential endpoints 10/min; uploads 30/min; messaging limits. 429 with `Retry-After`. |
| Headers | helmet: `Content-Security-Policy: default-src 'none'`, `frame-ancestors 'none'`, `X-Content-Type-Options`, HSTS in production, `X-Powered-By` removed. |
| CORS | Explicit allow-list (`CORS_ORIGINS`) with credentials; other origins get no CORS headers. |
| CSRF | SameSite=Strict, path-scoped cookie + Origin check on cookie endpoints; bearer tokens elsewhere. |
| Open redirects | Payment return URLs must be on `APP_PUBLIC_URL`. |
| Data exposure | Mappers whitelist fields; hashes, token state, internal integers never serialised (tested); sellers can't see buyer emails or other sellers' lines. |
| Errors & logs | Generic 500s; request IDs; pino redaction of `authorization`, cookies, passwords, tokens and codes; mail log transport never logs bodies. |
| Configuration | zod-validated env; refuses to boot in production with the sandbox provider, log-only email, dev email previews, or insecure cookies. |
| Auditing | Admin actions (suspensions, moderation, cancellations, refunds, category/promotion changes, report decisions) written to `AuditLog`. |
| Dependencies | `npm audit --omit=dev`: 0 vulnerabilities (after upgrades/overrides in §2). |

---

## 13. Testing

### 13.1 Strategy and tools

* **Unit tests** (`src/**/*.spec.ts`, Jest): money maths, promotion rules, delivery pricing, business-day estimates, environment validation (including production rules), Paystack gateway with a mocked `fetch` (request shapes, response mapping, error handling, signature verification), crypto/ID/text helpers.
* **Integration tests** (`test/*.e2e-spec.ts`, Jest + Supertest + socket.io-client): the whole Nest application (real guards, pipes, filters, interceptors) on a random port against a **real PostgreSQL 18** started by `embedded-postgres`, with the real migration applied by `prisma migrate deploy` and reference data seeded. Tests create their own users, shops and listings (with real image uploads) through the API.
* **Frontend unit tests** (`src/**/*.spec.ts`, Karma/Jasmine in headless Chrome): API client and interceptor (bearer header, refresh-and-retry), AuthService, CartService (guest bag, server bag, merge), OrdersService, ProductService (snapshot, server search parameters), and component smoke tests.
* **Browser end-to-end runs** against the real stack (Angular dev server → proxy → API → PostgreSQL) with puppeteer-core, used to verify the integrated workflows before delivery (the scripts were run ad hoc and are not part of the repository).

### 13.2 What is covered

| Suite | Highlights |
| --- | --- |
| `auth` (19) | Registration rules, httpOnly cookie attributes, no secrets in responses, mass-assignment rejection, invalid credentials (same message), **expired / tampered / foreign-signed / wrong-algorithm tokens**, role claim ignored, refresh rotation, **reuse detection revokes the family**, tab-race grace, cross-site refresh blocked, logout, password reset (wrong code, 5-attempt lockout, expiry, single use, signs out devices), change password, email verification, suspended accounts. |
| `catalog` (16) | Upload re-encoding and validation (fake image, tiny image, non-seller), fashion and tech listing creation, spec/subcategory filters, validation errors, **unauthorized modifications by other sellers/buyers/guests**, paused visibility, price-drop notification, delete vs archive, filters, sorting, pagination metadata, facets, **SQL/LIKE injection**, invalid filter values, **invalid product ids**, ETag 304. |
| `checkout` (20) | Stock-aware bag, guest merge, promos (invalid, minimum, per-user limit), server quotes and free-delivery threshold, regional express, COD order (stock, empty bag, snapshot prices, seller notified), **client totals ignored / stale total 409**, **idempotent double submit**, **insufficient stock after bagging**, **six-way race for the last unit**, sellers/empty bag blocked, order privacy (buyers and sellers), cancellation restock, **shipment transition rules**, COD completion, verified-purchase reviews, seller dashboard, address ownership. |
| `payments` (11) | Reservation and hidden-until-paid, hosted page → signed webhook → confirmation, **duplicate webhook deliveries processed once**, **missing/wrong signatures**, **forged or mismatched results not confirmed**, declined payment and retry, payment privacy, **reservation expiry restock**, late payment reinstated or refunded, paid cancellation refunded, no off-site redirects. |
| `messaging` (8) | Thread creation, realtime delivery, notifications, replies, read receipts, one thread per product, **unauthorized conversation access (other buyer/seller/guest)**, sellers can't start threads, plain-text storage, socket auth and **no event leakage**, notification privacy and preferences. |
| `admin` (8) | Role isolation, suspension with immediate sign-out and audit, suspended seller hidden, moderation, admin cancel, reports, promotions/categories, seller verification. |
| `database` (6) | CHECK constraints (stock, price, markdown, rating), unique constraints, single default address, restrict/cascade behaviour, migrations applied. |
| `rate-limit` (4) | Login throttled with 429 + Retry-After, security headers, CORS allow-list, health. |

### 13.3 Results (final run)

```
backend  $ npm test
  Test Suites: 12 passed, 12 total
  Tests:       113 passed, 113 total      (21 unit + 92 integration, real PostgreSQL 18.6)

frontend $ npm test   (CHROME_BIN pointing at headless Chrome)
  TOTAL: 29 SUCCESS

frontend $ npm run build   → success
backend  $ npm run build   → success;  npx tsc --noEmit → clean;  npm audit --omit=dev → 0 vulnerabilities
```

Browser end-to-end runs (headless Chrome against the running stack), all passing with no console errors:

1. Home and Shop pages render from the API → guest adds to bag → registers → bag merges into the account → checkout with Mobile Money → redirected to the sandbox hosted page → approves → returned to `/checkout/complete` → server verifies → "Thank you for your order", status Paid → stock decremented → seller sees the order in Seller Hub and marks it shipped → buyer's order page shows Shipped → buyer messages the seller from the product page → seller's inbox shows it → admin console shows the order and successful payment → seller is redirected away from `/admin` → session survives a reload.
2. Seller creates a listing with a real photo upload (served as WebP from `/uploads`) → buyer saves it (survives reload) → cash-on-delivery order with a saved address → listing sold out → buyer cancels → stock restored and seller notified → password reset via emailed code (development preview) signs out the old session → seller pauses (404 for shoppers) then deletes (archived because it has order history).

Bugs the tests found and that were fixed during development: concurrent duplicate webhooks were being re-processed instead of acknowledged as duplicates; the payment-return endpoint skipped re-checking attempts that the expiry job had marked abandoned (so a last-second payment would only have been caught by the webhook); the Docker image pruned the Prisma CLI it needs for migrations. One early integration run produced a burst of 500s (every request after a point failed, including sign-ups) at the moment an unrelated local PostgreSQL process was stopped by the development environment; it did not reproduce in the ten subsequent full runs and is recorded here for transparency.

### 13.4 Running the tests

```bash
cd backend
npm test                 # everything (starts and stops its own PostgreSQL)
npm run test:unit        # unit only, no database
npm run test:int         # integration only
TEST_DATABASE_URL=postgresql://USER:PASSWORD@host:5432/empty_db npm run test:int   # use an existing server (CI)
TEST_LOG_LEVEL=error npm test                                                # show server errors

cd ..                    # storefront
CHROME_BIN=/path/to/chrome npm test
```

---

## 14. Environment configuration

All variables are validated at startup by `src/config/env.ts`; a missing or malformed value stops the process with a list of problems. Blank values (`KEY=`) mean "unset". `backend/.env.example` lists every variable with comments.

| Variable | Default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | `development` | `development` \| `test` \| `production` |
| `PORT` | `3000` | HTTP port |
| `LOG_LEVEL` | `info` | pino level |
| `API_PUBLIC_URL` | `http://localhost:3000` | Public API URL (upload links, sandbox page) |
| `APP_PUBLIC_URL` | `http://localhost:4200` | Storefront URL (email links, payment return) |
| `CORS_ORIGINS` | `http://localhost:4200` | Comma-separated allowed origins |
| `TRUST_PROXY` | `0` | Number of proxies in front (client IP for rate limits) |
| `DATABASE_URL` | — (required) | PostgreSQL connection string |
| `JWT_ACCESS_SECRET` | — (required, ≥ 32 chars) | Access token signing key |
| `JWT_ACCESS_TTL_SECONDS` | `900` | Access token lifetime |
| `REFRESH_TTL_DAYS` / `REFRESH_SHORT_TTL_HOURS` | `30` / `12` | Refresh lifetime with / without "keep me signed in" |
| `TOKEN_PEPPER` | — (required, ≥ 32 chars) | HMAC key for reset codes and verification tokens |
| `COOKIE_SECURE` | `true` in production | `Secure` flag on the refresh cookie (must not be false in production) |
| `REQUIRE_EMAIL_VERIFICATION` | `false` | Require verified email to order (buyers) and list (sellers) |
| `RATE_LIMIT_TTL_SECONDS` / `RATE_LIMIT_MAX` | `60` / `300` | General per-IP limit |
| `AUTH_RATE_LIMIT_MAX` | `10` | Credential endpoints per minute |
| `PAYMENT_PROVIDER` | `sandbox` | `paystack` \| `sandbox` (sandbox refused in production) |
| `PAYSTACK_SECRET_KEY` | — | Required for Paystack (`sk_test_…` / `sk_live_…`) |
| `PAYSTACK_BASE_URL` | `https://api.paystack.co` | Override for testing |
| `SANDBOX_WEBHOOK_SECRET` | — | Required for the sandbox (≥ 16 chars) |
| `PAYMENT_RESERVATION_MINUTES` | `30` | How long unpaid online orders hold stock |
| `MAIL_TRANSPORT` | `log` | `smtp` \| `log` (log refused in production) |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASSWORD` | — / `587` / `false` | SMTP server |
| `MAIL_FROM` | `Taweh Shops <no-reply@example.com>` | Sender |
| `EXPOSE_DEV_EMAIL_PREVIEW` | `false` | Development only: include reset codes/verify tokens in API responses when mail isn't delivered (refused in production) |
| `UPLOAD_DIR` / `UPLOAD_MAX_BYTES` | `uploads` / `5242880` | Image storage directory / per-file limit |
| `SWAGGER_ENABLED` | `true` outside production | Serve `/api/docs` |
| `SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD` / `SEED_DEMO_DATA` | dev defaults | Seed script (admin password required, ≥ 12 chars, in production; demo data off in production) |

Generate secrets with `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.

---

## 15. Running the backend locally

Requirements: Node.js ≥ 20.11 (developed on 22). PostgreSQL is optional — the repo can run one for you.

```bash
# 1. Install
cd backend && npm install

# 2. Configure
cp .env.example .env
#   set JWT_ACCESS_SECRET, TOKEN_PEPPER and SANDBOX_WEBHOOK_SECRET (any long random strings)
#   optional for development: EXPOSE_DEV_EMAIL_PREVIEW=true (shows reset codes on screen)

# 3. Database — either
npm run db:local                  # terminal 1: real PostgreSQL on :5433 (data in backend/.local-db/)
#    or point DATABASE_URL at your own PostgreSQL 14+, or: docker compose up db

# 4. Schema and data
npm run db:migrate                # apply migrations
npm run db:seed                   # categories, delivery options, promo codes, admin, demo shops & 252 listings

# 5. Run
npm run start:dev                 # http://localhost:3000  ·  Swagger UI: http://localhost:3000/api/docs

# 6. Storefront (repo root, second terminal)
cd .. && npm install && npm start # http://localhost:4200  (proxies /api, /uploads and /socket.io to :3000)
```

Demo accounts created by the seed (development only):

| Role | Email | Password |
| --- | --- | --- |
| Buyer | `ama@example.com` | `DemoPassword123` |
| Seller (any seed shop) | `<shop-id>@example.com`, e.g. `sole-revival@example.com`, `circle-tech-hub@example.com` | `DemoPassword123` |
| Admin | `admin@example.com` | `AdminPassword123` |

With `PAYMENT_PROVIDER=sandbox`, Mobile Money and card checkouts open the sandbox's hosted page on `:3000`; choose **Approve** or **Decline**.

---

## 16. Database setup and migrations

```bash
npm run db:migrate          # prisma migrate deploy — apply pending migrations (safe for production)
npm run db:migrate:dev      # prisma migrate dev — create a new migration from schema changes (development)
npm run db:seed             # idempotent; re-running updates reference data and skips existing listings
npm run db:seed:prod        # compiled seed inside the Docker image (node dist-seed/prisma/seed.js)
npm run prisma:generate     # regenerate the client after editing schema.prisma
```

Changing the schema:

1. Edit `prisma/schema.prisma`.
2. `npm run db:migrate:dev -- --name describe_change` (or `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --script` to write SQL by hand).
3. If the change needs a CHECK constraint, partial index or data backfill, add the SQL to the generated `migration.sql` — Prisma doesn't manage CHECK constraints, so they survive future diffs.
4. Commit the migration folder. Deploy with `npm run db:migrate`.

Note: Prisma blocks `migrate reset` when run by AI coding agents; that destructive command must be run by a person.

---

## 17. Deployment guide

### 17.1 Container

`backend/Dockerfile` builds a two-stage image (Node 22 slim, non-root `node` user, `tini`, health check on `/api/v1/health/ready`). On start it runs `prisma migrate deploy`, then the API.

```bash
cd backend
docker build -t taweh-api .
docker run -p 3000:3000 --env-file .env.production -v taweh-uploads:/app/uploads taweh-api
docker compose up --build          # local PostgreSQL + API
docker compose exec api npm run db:seed:prod
```

### 17.2 Production checklist

1. **PostgreSQL** 14+ (managed service recommended) with backups; `DATABASE_URL` with TLS (`?sslmode=require`) and a pool size suited to your instance (`&connection_limit=10`).
2. **Secrets**: unique `JWT_ACCESS_SECRET`, `TOKEN_PEPPER`; from a secret manager, never committed.
3. **Payments**: `PAYMENT_PROVIDER=paystack`, `PAYSTACK_SECRET_KEY=sk_live_…`. In the Paystack dashboard set the webhook URL to `https://<api-host>/api/v1/payments/webhooks/paystack`. Test end to end with `sk_test_…` keys first.
4. **Email**: `MAIL_TRANSPORT=smtp` and SMTP credentials (any provider); verify the sender domain (SPF/DKIM).
5. **URLs & CORS**: `API_PUBLIC_URL`, `APP_PUBLIC_URL`, `CORS_ORIGINS` set to the real HTTPS origins.
6. **Same-site routing (recommended)**: serve the storefront and the API on one origin — e.g. CDN/static hosting for `dist/ecoms/browser` and a reverse proxy routing `/api`, `/uploads` and `/socket.io` (with WebSocket upgrade) to the API. The storefront calls relative `/api/v1` URLs and the refresh cookie is `SameSite=Strict`, so this is the configuration the code assumes. Example (nginx):
   ```nginx
   location /api/      { proxy_pass http://api:3000; proxy_set_header X-Forwarded-For $remote_addr; proxy_set_header X-Forwarded-Proto $scheme; }
   location /uploads/  { proxy_pass http://api:3000; }
   location /socket.io/ { proxy_pass http://api:3000; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }
   location /          { root /srv/storefront; try_files $uri /index.html; }
   ```
   and set `TRUST_PROXY=1`.
7. **Uploads**: mount `UPLOAD_DIR` on persistent storage (a volume, or shared storage for multiple instances).
8. **Seed**: run the seed once with `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` (demo data is off in production).
9. **Monitoring**: logs are JSON on stdout (ship them to your log platform; every response carries `X-Request-Id`). Use `/api/v1/health/live` for liveness and `/api/v1/health/ready` for readiness. Unhandled errors are logged at `error` level with stack and request id — point an alerting rule or an error tracker (e.g. Sentry) at them.

The process refuses to start if production settings are unsafe (sandbox payments, log-only email, dev email previews, `COOKIE_SECURE=false`).

### 17.3 Scaling

The API is stateless apart from three things to address before running more than one instance: (1) Socket.IO needs the Redis adapter so events reach sockets on other instances; (2) rate-limit counters are in memory per instance (use a Redis throttler storage); (3) the reservation sweep runs on every instance — safe because of row locks, but wasteful (run it on one instance or behind a lock). Run `prisma migrate deploy` as a release step rather than in every container when scaling out.

---

## 18. Future improvements and known limitations

**Needs credentials or accounts before going live**

* **Paystack** is implemented to Paystack's documented API and unit-tested with mocked HTTP, but has **not been run against Paystack's servers** here (no keys were available). Run a full checkout and refund with `sk_test_…` keys and a webhook pointed at a public URL before launch.
* **Email** is implemented with SMTP but no SMTP server was connected in development; emails were verified through the test outbox and a nodemailer stream transport.
* **SMS** notifications: the preference is stored, but no SMS provider is integrated.

**Not implemented yet**

* **Seller payouts / settlement**: the help centre describes Mobile Money payouts after delivery, but there is no payout ledger or transfer integration (Paystack subaccounts/split payments would be the natural fit).
* **Flutterwave or direct MoMo APIs**: only Paystack and the sandbox implement the gateway interface.
* **Returns and disputes after delivery**: completed orders can't be cancelled or refunded through the API; partial refunds are not supported.
* **Guest checkout**: removed on purpose — checkout now requires a buyer account (guests can still build a bag on their device; it merges on sign-in).
* **Object storage** for images (S3/GCS): `StorageService` writes to local disk; swapping it for object storage is a contained change.
* **Email verification** is tracked and enforceable but off by default (`REQUIRE_EMAIL_VERIFICATION=false`) so demo accounts and development flows aren't blocked.
* **HTML email templates**, message attachments, typing indicators, review photos, seller replies to reviews.

**Scale and operations**

* The storefront's catalogue snapshot (`/products/catalog`, capped at 2,000) powers instant rails and recommendations. Beyond a few thousand listings, move the remaining client-side rails to server endpoints (search already is).
* Full-text search uses trigram `LIKE`; for typo tolerance and synonyms, move to PostgreSQL full-text search with `tsvector`, or a search service (Meilisearch/OpenSearch).
* Multi-instance readiness items in §17.3 (Redis adapter, shared rate-limit store, single sweep runner).
* Seller stock edits set an absolute value; a concurrent checkout in the same instant could be overwritten. Optimistic versioning on variants would close this.
* Add a CI pipeline running both test suites, `npm audit`, and a container scan; add OpenTelemetry tracing.

---

## 19. Appendix: how the storefront uses the API

The Angular app keeps its component code and public service APIs; the services' data sources changed from `localStorage` to the API.

| Frontend piece | Now backed by |
| --- | --- |
| `core/api.ts` | `Api` (promise wrapper that unwraps `{ data }` and throws `ApiError` with the backend's `code`), `SessionStore` (access token in memory; single-flight refresh with race retry), `authInterceptor` (bearer header; on `TOKEN_EXPIRED` refresh once and retry). |
| `core/realtime.ts` | One Socket.IO connection per tab, re-created when the token changes. |
| `AuthService` | `/auth/*`, `/users/me/*`; session restored on startup via the refresh cookie (`provideAppInitializer`); sign-in/out broadcast to other tabs. |
| `ProductService` | `/products/catalog` snapshot for synchronous lookups and rails; `search()` → `GET /products` (Shop page), `suggestRemote()` → `/products/suggest` (header search, debounced, with instant local results), `load(id)` for fresh stock on product pages. |
| `CartService` | Guest bag in `localStorage`; buyer bag via `/cart/*`; merge on sign-in; delivery options from `/shipping/methods`. |
| `WishlistService` | Guest list locally; account list via `/wishlist/*`; merge on sign-in. |
| `OrdersService` | `/orders`, `/payments/*`, `/sellers/me/orders/*`; refreshes on `order:updated`. |
| `ListingsService` | `/sellers/me/products`, `/uploads/product-images`, `/products` writes. |
| `MessagesService`, `NotificationsService` | `/conversations/*`, `/notifications/*` + socket events. |
| `ReviewsService`, `SellersService`, `ReportsService` | `/products/:id/reviews`, `/sellers`, `/reports`. |
| Checkout page | No card/MoMo inputs; places the order with an idempotency key and `expectedTotal`, then redirects to the provider's page. |
| `/checkout/complete` | Payment return page: verifies with the API, shows confirmed / pending / failed, offers "Pay now" retry. |
| `/verify-email` | Email verification landing page. |
| `/admin/*` | New admin console: overview, users & shops, listing moderation, orders (cancel/refund), payments monitor, reports, promotions. |
| Product page | Fresh listing load, server reviews, verified-purchase review form, "Report this listing". |
| Seller Hub | Dashboard from `/sellers/me/dashboard`; listings, orders and shop profile via the API; Model and Warranty fields for electronics. |

The hard-coded catalogue (`src/app/data/catalog*.ts`, `sellers.ts`, `reviews-seed.ts`) was converted into `backend/prisma/seed-data/catalog.json` and moved out of the storefront to `backend/prisma/seed-data/storefront-source/` (reference only). `taxonomy.ts` (navigation, labels, collection descriptions), `images.ts` and `looks.ts` (editorial content) remain in the frontend as UI configuration.
