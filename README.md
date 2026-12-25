# Thrifted-app

Thrifted-app pairs an Angular storefront and Seller Studio with independently containerized NestJS microservices, isolated PostgreSQL databases, NATS JetStream event streaming, and Traefik v3 with automated HTTPS. Every seller gets a secure, custom-domain online store where core business domains like catalog, orders, and payments deploy, upgrade, and scale independently without touching a shared codebase or disrupting other stores—while buyers can browse curated thrift drops, filter live inventory, and check out securely with real-time stock updates.

## Architecture

- **Edge Routing & Automated HTTPS (`backend/infra/traefik/`)**: Traefik v3 terminates TLS on port `443` (redirecting `80 -> 443`) using auto-renewed Let's Encrypt wildcard certificates (`*.thrifted.app` via DNS-01) for seller subdomains and per-host ACME certificates for custom seller domains. Incoming hosts resolve to a tenant context (`X-Seller-Id`, `X-Seller-Slug`) and route `/api/<domain>` requests to each seller's registered upstream.
- **Independent Domain Services (`backend/services/`)**:
  - `sellers` (port `3001`, `sellers_db`): Independent store management, custom domain lookup, and the per-seller business domain deployment registry (`catalog`, `orders`, `payments` with endpoint, version, and deployment state).
  - `catalog` (port `3002`, `catalog_db`): Seller-scoped product catalog and inventory management, subscribed to `orders.order.placed` for idempotent stock decrements.
  - `orders` (port `3003`, `orders_db`): Seller-scoped order creation and lookup, publishing `orders.order.placed` events over NATS JetStream.
- **Shared Contracts (`backend/packages/contracts/`)**: TypeScript DTOs, tenant headers/guards (`X-Seller-Id`, `X-Seller-Slug`), and NATS JetStream stream/consumer helpers.
- **Database Isolation & Async Messaging**: Each NestJS service owns an isolated PostgreSQL database (`sellers_db`, `catalog_db`, `orders_db`) strictly scoped by `seller_id`, communicating asynchronously over NATS JetStream with zero cross-domain table coupling.
- **Storefront & Seller Studio (`src/`)**: Angular application featuring multi-store browsing, live search and filtering, quick-view item details, per-shop bag and checkout flow, and a Seller Studio for inspecting store inventory, orders, and deployed business domains.

## Repository Structure

```text
Thrifted-app/
├── src/                        # Angular storefront & Seller Studio
├── public/                     # Static frontend assets
├── backend/
│   ├── packages/contracts/     # Shared TypeScript contracts, tenant guard, NATS helpers
│   ├── services/
│   │   ├── sellers/            # Store & domain deployment registry service (port 3001)
│   │   ├── catalog/            # Seller-scoped products & inventory service (port 3002)
│   │   └── orders/             # Seller-scoped orders service (port 3003)
│   ├── infra/
│   │   ├── postgres/           # Isolated per-domain database initialization
│   │   └── traefik/            # Traefik v3 gateway & multi-tenant routing config
│   └── docker-compose.yml      # Local multi-service stack (Traefik, Postgres, NATS, services)
├── angular.json
└── package.json
```

## Getting Started

### Frontend (Angular)

```bash
npm install
npm start
```

Open `http://localhost:4200` in your browser.

### Backend (Docker Compose)

```bash
cd backend
docker compose up --build
```

- API Gateway: `http://localhost`
- Traefik Dashboard: `http://localhost:8080`
- NATS Monitoring: `http://localhost:8222`

See `backend/README.md` for service endpoints and sample `curl` requests.
