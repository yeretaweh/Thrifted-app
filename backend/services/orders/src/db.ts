import { Pool } from 'pg';

export const pool = new Pool({
  connectionString:
    process.env.ORDERS_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgres://thrifted:thrifted@localhost:5432/orders_db',
  max: 10,
});

/** Schema owned exclusively by the orders domain (orders_db). */
export const SCHEMA_SQL = `


CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  seller_id UUID NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed' CHECK (status IN ('placed', 'cancelled', 'fulfilled')),
  customer_email TEXT,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'USD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders (seller_id);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL,
  product_id UUID NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0)
);

CREATE INDEX IF NOT EXISTS order_items_order_idx ON order_items (order_id);
`;

export async function initSchema(): Promise<void> {
  await pool.query(SCHEMA_SQL);
}
