# Taweh Shops — Pre-loved Fashion & Tech Marketplace

An Angular 20 + Tailwind CSS 4 marketplace for buying quality second-hand clothing, sneakers, bags, accessories, electronics and home appliances from independent sellers across Ghana.

The storefront (this folder) talks to the **Taweh API** in [`backend/`](backend) — NestJS, PostgreSQL, Paystack payments and realtime messaging. How the backend is built is documented in **[BACKEND_ARCHITECTURE.md](BACKEND_ARCHITECTURE.md)**.

## Getting started

```bash
# 1. API (see BACKEND_ARCHITECTURE.md §15 for details)
cd backend && npm install && cp .env.example .env   # then set the three secrets in .env
npm run db:local          # terminal 1: local PostgreSQL on :5433 (or use your own / docker compose up db)
npm run db:migrate && npm run db:seed
npm run start:dev         # terminal 2: http://localhost:3000 · API docs at /api/docs

# 2. Storefront (repo root)
npm install
npm start                 # http://localhost:4200 — proxies /api, /uploads and /socket.io to :3000
npm run build             # production build to dist/
npm test                  # unit tests (Karma + Jasmine, headless Chrome; set CHROME_BIN if needed)
```

## Features

- **Departments & categories** — Men, Women, Unisex and Technology & Electronics (phones, computers, TV & entertainment, home & kitchen appliances, with subcategories such as iPhones, laptops, OLED TVs or rice cookers), each with dedicated categories, plus collections for New Arrivals, Trending, Deals, Flash Deals, Vintage, Bags & Backpacks, Watches, Jewelry and Shoes.
- **Shop pages** (`/shop/:dept/:category`, `/collections/:slug`) — filter by category, gender, size, price, colour, brand, condition, stock and sale; sort by recommended, newest, popularity, rating, price or discount; paginated. Filters live in the URL so results are shareable.
- **Search** — live suggestions (products, categories, brands), keyboard navigation, recent and popular searches, relevance-ranked results.
- **Product pages** — gallery with hover zoom (swipe on mobile), colour/size/quantity selection with disabled unavailable sizes, condition grading, delivery estimates, seller card, specs, reviews with a write-a-review form, and related / same-seller / recently viewed rails.
- **Quick view**, **size guide** with a measurement-based size finder, **wishlist**, **bag** with promo codes (`THRIFT10`, `WELCOME15`, `SNEAKERS20`) and free-delivery progress, **checkout** (Mobile Money or card via Paystack's hosted page, or cash on delivery) and **order confirmation**.
- **Stock tracking** — stock is reserved atomically at checkout on the server; one-of-a-kind pieces show as sold out and can't be oversold.
- **Smart recommendations** from viewed, saved and bagged items; **seller profiles**; curated **style looks**; **accounts** with order history.

## Accounts, roles and dashboards

- **Buyers** get a portal at `/account`: overview, profile and photo, orders (tracking timeline, payment and delivery status, cancellation before dispatch), wishlist with add-to-bag, bag, messages with sellers, notifications and settings (password, notification preferences, delivery addresses, theme and shopping preferences).
- **Sellers** get Seller Hub at `/seller-hub`: sales overview, order fulfilment (mark shipped → out for delivery → delivered, with tracking numbers), listings (edit price/stock, mark down, pause, create new listings with photos), buyer messages, shop profile and settings.
- **Admins** get a console at `/admin`: marketplace overview, users and shop verification, listing moderation, orders (cancel and refund), payments monitor, reports and promotions.
- Routes are protected by role guards (`roleGuard('buyer' | 'seller' | 'admin')`, `guestGuard`, `checkoutGuard`) for navigation; **the API enforces every rule** (roles, ownership, stock, prices, order transitions).
- Passwords are hashed with Argon2id on the server. The access token lives in memory and a rotating, httpOnly refresh cookie keeps you signed in (12 hours, or 30 days with "keep me signed in"); changing or resetting a password signs out every other device.
- Password reset emails a 6-digit code that expires after 15 minutes and allows 5 attempts. In development without a mail server, the API can preview the code on screen (`EXPOSE_DEV_EMAIL_PREVIEW=true`), labelled as such.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Buyer | `ama@example.com` | `DemoPassword123` |
| Seller (any seed shop) | `<shop-id>@example.com`, e.g. `sole-revival@example.com`, `circle-tech-hub@example.com` | `DemoPassword123` |
| Admin | `admin@example.com` | `AdminPassword123` |

These are created by `npm run db:seed` in development only. Sign in as a buyer in one browser and a seller in another (or a private window) to watch messages and order updates arrive live. With the default sandbox payment provider, Mobile Money and card checkouts open a clearly labelled test payment page where you approve or decline.

## Theme

Light, Dark or System (follows the device), switchable from the header and account settings and remembered between visits. Dark mode works by remapping Tailwind's colour tokens in `src/styles.css` rather than adding `dark:` classes to every template; areas over photography use `.on-media` to keep their original colours. An inline script in `index.html` applies the theme before first paint.

## Architecture

```
src/app/
  core/          API client (envelope, errors, token refresh interceptor) and Socket.IO connection
  models/        Product, Seller, Review, Look types
  data/          Taxonomy (departments, collections, sizes, conditions), looks, image URL helpers
  services/      Auth, Product (catalogue snapshot + server search), Cart, Wishlist, Orders, Listings,
                 Messages, Notifications, Reviews, Sellers, Reports, Recommendation, RecentlyViewed, UI
  components/    Reusable UI: header, footer, product card/rail, search bar, quick view,
                 size guide, size/colour selectors, modal, toasts, pagination, icons…
  pages/         Routed, lazily-loaded pages (incl. Seller Hub and the admin console)
backend/         NestJS API, Prisma schema & migrations, seed data, tests — see BACKEND_ARCHITECTURE.md
```

State is held in Angular signals; services load it from the API and update live over the socket. Only guest conveniences stay on the device (`taweh_*` keys): a guest bag and wishlist (merged into the account on sign-in), recently viewed items, recent searches and the theme.

> Payments go through Paystack (cards and Mobile Money) when `PAYMENT_PROVIDER=paystack`; card details are entered on Paystack's page and never reach our servers. Development uses a built-in sandbox gateway — no money moves.

## Images

Product and editorial photography is served from the Unsplash CDN (see `src/app/data/images.ts`), which lets us request exact crops and sizes. A few electronics photos (feature phones, fans, air conditioners, a rice cooker, a soundbar, a power bank, a vintage kettle) come from CC0/public-domain sources via Openverse and are hosted locally in `public/images/tech` — see `CREDITS.md` there. If an image fails to load, `public/images/placeholder.svg` is shown instead.
