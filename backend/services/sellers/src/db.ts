import { Pool } from 'pg';

export const pool = new Pool({
  connectionString:
    process.env.SELLERS_DATABASE_URL ??
    process.env.DATABASE_URL ??
    'postgres://thrifted:thrifted@localhost:5432/sellers_db',
  max: 10,
});

/** Schema owned exclusively by the sellers domain (sellers_db). */
export const SCHEMA_SQL = `


CREATE TABLE IF NOT EXISTS stores (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  custom_domain TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS store_domains (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id UUID NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  domain_key TEXT NOT NULL CHECK (domain_key IN ('catalog', 'orders', 'payments')),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  deployed BOOLEAN NOT NULL DEFAULT FALSE,
  endpoint TEXT,
  version TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (store_id, domain_key)
);

CREATE INDEX IF NOT EXISTS store_domains_store_idx ON store_domains (store_id);
`;

export async function initSchema(): Promise<void> {
  await pool.query(SCHEMA_SQL);
}
