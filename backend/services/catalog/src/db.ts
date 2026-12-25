import { Pool } from 'pg';

export const pool = new Pool({
  connectionString:
    process.env.CATALOG_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgres://thrifted:thrifted@localhost:5432/catalog_db',
  max: 10,
});

/** Schema owned exclusively by the catalog domain (catalog_db). */
export const SCHEMA_SQL = `


CREATE TABLE IF NOT EXISTS products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL,
  sku TEXT,
  name TEXT NOT NULL,
  description TEXT,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (seller_id, sku)
);

CREATE INDEX IF NOT EXISTS products_seller_idx ON products (seller_id);

-- Idempotency ledger so a redelivered orders.order.placed event never decrements stock twice.
CREATE TABLE IF NOT EXISTS processed_events (
  event_id UUID PRIMARY KEY,
  subject TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

export async function initSchema(): Promise<void> {
  await pool.query(SCHEMA_SQL);
}
