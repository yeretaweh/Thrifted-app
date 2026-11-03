# Taweh Shops — Pre-loved Fashion & Tech Marketplace

An Angular 20 + Tailwind CSS 4 marketplace for buying quality second-hand clothing, sneakers, bags, accessories, electronics and home appliances from independent sellers across Ghana.

## Getting started

```bash
npm install
npm start          # http://localhost:4200
npm run build      # production build to dist/
npm test           # unit tests (Karma + Jasmine)
```

## Features

- **Departments & categories** — Men, Women, Unisex and Technology & Electronics (phones, computers, TV & entertainment, home & kitchen appliances, with subcategories such as iPhones, laptops, OLED TVs or rice cookers), each with dedicated categories, plus collections for New Arrivals, Trending, Deals, Flash Deals, Vintage, Bags & Backpacks, Watches, Jewelry and Shoes.
- **Shop pages** (`/shop/:dept/:category`, `/collections/:slug`) — filter by category, gender, size, price, colour, brand, condition, stock and sale; sort by recommended, newest, popularity, rating, price or discount; paginated. Filters live in the URL so results are shareable.
- **Search** — live suggestions (products, categories, brands), keyboard navigation, recent and popular searches, relevance-ranked results.
- **Product pages** — gallery with hover zoom (swipe on mobile), colour/size/quantity selection with disabled unavailable sizes, condition grading, delivery estimates, seller card, specs, reviews with a write-a-review form, and related / same-seller / recently viewed rails.
- **Quick view**, **size guide** with a measurement-based size finder, **wishlist**, **bag** with promo codes (`THRIFT10`, `WELCOME15`, `SNEAKERS20`) and free-delivery progress, **checkout** (Mobile Money, card or cash on delivery) and **order confirmation**.
- **Stock tracking** — buying an item reduces its stock everywhere; one-of-a-kind pieces show as sold out.
- **Smart recommendations** from viewed, saved and bagged items; **seller profiles**; curated **style looks**; **accounts** with order history.

## Accounts, roles and dashboards

- **Buyers** get a portal at `/account`: overview, profile and photo, orders (tracking timeline, payment and delivery status, cancellation before dispatch), wishlist with add-to-bag, bag, messages with sellers, notifications and settings (password, notification preferences, delivery addresses, theme and shopping preferences).
- **Sellers** get Seller Hub at `/seller-hub`: sales overview, order fulfilment (mark shipped → out for delivery → delivered, with tracking numbers), listings (edit price/stock, mark down, pause, create new listings with photos), buyer messages, shop profile and settings.
- Routes are protected by role guards (`roleGuard('buyer' | 'seller')`, `guestGuard`, `checkoutGuard`), and the services enforce the same rules (sellers can't buy, only conversation participants can read a thread, sellers can only update their own shipments and listings).
- Passwords are hashed with PBKDF2 (per-account salt). Sessions expire (12 hours, or 30 days with "keep me signed in"), and changing or resetting a password signs out every other session.
- Password reset issues a 6-digit code that expires after 15 minutes and allows 5 attempts. **No mail server is connected**, so the "email" is previewed on screen and labelled as such.

### Demo accounts

| Role | Email | Password |
| --- | --- | --- |
| Buyer | `ama@example.com` | `DemoPassword123` |
| Seller (any seed shop) | `<shop-id>@example.com`, e.g. `sole-revival@example.com`, `circle-tech-hub@example.com` | `DemoPassword123` |

Data is shared across tabs in the same browser, so you can sign in as a buyer in one tab and a seller in another (untick "Keep me signed in" so each tab keeps its own session) and watch messages and order updates arrive live.

## Theme

Light, Dark or System (follows the device), switchable from the header and account settings and remembered between visits. Dark mode works by remapping Tailwind's colour tokens in `src/styles.css` rather than adding `dark:` classes to every template; areas over photography use `.on-media` to keep their original colours. An inline script in `index.html` applies the theme before first paint.

## Architecture

```
src/app/
  models/        Product, Seller, Review, Look types
  data/          Catalog listings, taxonomy (departments, collections, sizes, conditions),
                 sellers, looks, seeded reviews, image URL helpers
  services/      ProductService (catalog + search/filter/sort/facets), Cart, Wishlist,
                 RecentlyViewed, Reviews, Orders, Inventory, Recommendation, Auth, UI
  components/    Reusable UI: header, footer, product card/rail, search bar, quick view,
                 size guide, size/colour selectors, modal, toasts, pagination, icons…
  pages/         Routed, lazily-loaded pages
```

State is held in Angular signals. Bag, wishlist, recently viewed, reviews, orders, stock and accounts persist to `localStorage` (`taweh_*` keys), so everything works without a backend. To connect an API, replace the data sources in `ProductService`, `OrdersService` and `AuthService`. Their public methods are what the rest of the app uses.

> Payments are not connected to a provider: checkout validates details and records the order locally, but no money is charged and card numbers are never stored.

## Images

Product and editorial photography is served from the Unsplash CDN (see `src/app/data/images.ts`), which lets us request exact crops and sizes. A few electronics photos (feature phones, fans, air conditioners, a rice cooker, a soundbar, a power bank, a vintage kettle) come from CC0/public-domain sources via Openverse and are hosted locally in `public/images/tech` — see `CREDITS.md` there. If an image fails to load, `public/images/placeholder.svg` is shown instead.
