# Thrifted-app backend

Microservice-ready backend for **Thrifted-app**, an e-commerce platform where every seller runs like an
independent online store and can independently deploy its own business domains (catalog, orders, payments).

Stack: **NestJS (TypeScript)** services, **Traefik v3** API gateway, **PostgreSQL** with one database per domain,
and **NATS JetStream** for asynchronous events between domains. It lives in `backend/` next to the Angular app and
does not touch any Angular files.

## Architecture

```
                 *.thrifted.localhost / seller custom domains / localhost
                                      |
                               [ Traefik v3 ]  :80  (dashboard :8080)
            /api/sellers/*            |  /api/catalog/*          |  /api/orders/*
                  v                   v                          v
        [ sellers-service ]   [ catalog-service ]        [ orders-service ]
             :3001                  :3002                      :3003
               |                      |                          |
          sellers_db              catalog_db                  orders_db        (PostgreSQL, isolated)
               |                      |                          |
               +---------------- [ NATS JetStream ] -------------+
                         stream THRIFTED: sellers.> catalog.> orders.>
```

### Domain boundaries

| Domain | Service | Database | Owns |
| --- | --- | --- | --- |
| Sellers | `services/sellers` | `sellers_db` | Stores, slugs, custom domains, per-seller business-domain registry |
| Catalog | `services/catalog` | `catalog_db` | Seller-scoped products and inventory |
| Orders | `services/orders` | `orders_db` | Seller-scoped orders and order items |

Each service owns its database and schema and never reads another domain's tables. Cross-domain communication
happens only through NATS events. Shared TypeScript contracts (DTOs, event payloads, subject names, tenant helpers)
live in `packages/contracts`.

### Tenant scoping

Catalog and orders routes require the `X-Seller-Id` header (a seller UUID); `X-Seller-Slug` is optional.
The shared `TenantGuard` rejects requests without a valid `X-Seller-Id`, and every query filters by `seller_id`,
so one seller can never read or modify another seller's products or orders. Traefik passes the original `Host`
header through, so seller subdomains (`<slug>.thrifted.localhost`) and custom domains reach the services unchanged.

### Independent seller domain deployment

When a store is created, the sellers service registers the business domains `catalog`, `orders` and `payments`
for it (`enabled: true`, `deployed: false`, meaning the platform default deployment serves them).
A seller can deploy a domain independently (its own container, version or host) and record it with
`PATCH /sellers/:id/domains`, setting `deployed`, `endpoint`, `version` and free-form `metadata`.
Each change publishes `sellers.domains.updated`, so a gateway or router can later send that seller's traffic for
that domain to the seller's own endpoint. Each service also ships its own `Dockerfile`, so domains are built and
deployed separately.

### Events

| Subject | Publisher | Consumer |
| --- | --- | --- |
| `sellers.store.created` | sellers | (any future domain) |
| `sellers.domains.updated` | sellers | (gateway / router) |
| `catalog.product.created` | catalog | (any future domain) |
| `orders.order.placed` | orders | catalog (decrements stock, idempotent via `processed_events`) |

## Layout

```
backend/
  package.json              npm workspaces (packages/*, services/*)
  package-lock.json
  tsconfig.base.json
  docker-compose.yml
  .env.example
  packages/contracts/       shared DTOs, events, NATS subjects, tenant middleware/guard/decorator, JetStream helper
  services/sellers/         sellers domain (port 3001) + Dockerfile
  services/catalog/         catalog domain (port 3002) + Dockerfile
  services/orders/          orders domain  (port 3003) + Dockerfile
  infra/postgres/init-databases.sql
  infra/traefik/traefik.yml
  infra/traefik/dynamic.yml
```

## Quickstart (Docker)

```bash
cd backend
docker compose up --build
```

- Gateway: http://localhost (Traefik dashboard: http://localhost:8080)
- Direct service ports: sellers 3001, catalog 3002, orders 3003
- PostgreSQL: localhost:5432 (user `thrifted`, password `thrifted`)
- NATS: localhost:4222 (monitoring http://localhost:8222)

Stop and remove containers with `docker compose down` (add `-v` to also reset the databases).

## Local development without Docker for the services

```bash
cd backend
cp .env.example .env
npm install
npm run build
# start Postgres (with sellers_db, catalog_db, orders_db created) and NATS with JetStream, then:
npm run start:sellers
npm run start:catalog
npm run start:orders
```

Checks: `npm run build`, `npm run typecheck`, `npm run lint`.

## API

### Sellers (through the gateway: `/api/sellers`)

| Method | Service path | Gateway path | Description |
| --- | --- | --- | --- |
| GET | `/health` | `/api/sellers/health` | Health (database + NATS) |
| POST | `/sellers` | `/api/sellers` | Create a store |
| GET | `/sellers` | `/api/sellers` | List stores (`?domain=shop.example.com` resolves a custom domain) |
| GET | `/sellers/:slug` | `/api/sellers/:slug` | Get a store and its domain registry |
| PATCH | `/sellers/:id/domains` | `/api/sellers/:id/domains` | Update the seller's business-domain deployments |

### Catalog (through the gateway: `/api/catalog`, requires `X-Seller-Id`)

| Method | Service path | Gateway path | Description |
| --- | --- | --- | --- |
| GET | `/health` | `/api/catalog/health` | Health |
| GET | `/products` | `/api/catalog/products` | List this seller's products |
| POST | `/products` | `/api/catalog/products` | Create a product |
| PATCH | `/products/:id/inventory` | `/api/catalog/products/:id/inventory` | Set `stock` or apply `delta` |

### Orders (through the gateway: `/api/orders`, requires `X-Seller-Id`)

| Method | Service path | Gateway path | Description |
| --- | --- | --- | --- |
| GET | `/health` | `/api/orders/health` | Health |
| GET | `/orders` | `/api/orders` | List this seller's orders |
| POST | `/orders` | `/api/orders` | Place an order (publishes `orders.order.placed`) |
| GET | `/orders/:id` | `/api/orders/:id` | Get one order |

## Sample calls (through Traefik)

```bash
# Create a seller store
curl -X POST http://localhost/api/sellers \
  -H 'Content-Type: application/json' \
  -d '{"name":"Vintage Lane","slug":"vintage-lane","customDomain":"shop.vintagelane.com"}'

# Read it back (copy the "id" from the response; that is the seller id)
curl http://localhost/api/sellers/vintage-lane

# Record that the seller deployed its own catalog
curl -X PATCH http://localhost/api/sellers/<SELLER_ID>/domains \
  -H 'Content-Type: application/json' \
  -d '{"domains":[{"domain":"catalog","deployed":true,"endpoint":"https://catalog.vintagelane.com","version":"1.2.0"}]}'

# Create a product for that seller
curl -X POST http://localhost/api/catalog/products \
  -H 'Content-Type: application/json' -H 'X-Seller-Id: <SELLER_ID>' \
  -d '{"name":"Levi 501 jeans","sku":"LEV-501","priceCents":4500,"stock":10}'

# List products
curl http://localhost/api/catalog/products -H 'X-Seller-Id: <SELLER_ID>'

# Adjust inventory
curl -X PATCH http://localhost/api/catalog/products/<PRODUCT_ID>/inventory \
  -H 'Content-Type: application/json' -H 'X-Seller-Id: <SELLER_ID>' -d '{"delta":5}'

# Place an order (catalog decrements stock asynchronously via NATS)
curl -X POST http://localhost/api/orders \
  -H 'Content-Type: application/json' -H 'X-Seller-Id: <SELLER_ID>' \
  -d '{"customerEmail":"buyer@example.com","items":[{"productId":"<PRODUCT_ID>","quantity":2,"unitPriceCents":4500}]}'

# Same call on the seller's subdomain
curl http://vintage-lane.thrifted.localhost/api/catalog/products -H 'X-Seller-Id: <SELLER_ID>'
```

On Windows PowerShell, use `curl.exe` and put the JSON in single quotes carefully, or call the APIs from a REST client.

## Push to GitHub

From the `Thrifted-app` root:

```bash
git status
git add backend
git commit -m "Add microservice-ready backend (NestJS, Traefik, PostgreSQL, NATS)"
git push
```

`backend/.gitignore` keeps `node_modules/`, `dist/` and `.env` out of the commit.
