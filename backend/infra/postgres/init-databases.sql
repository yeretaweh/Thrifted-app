-- Runs once, on first start of the postgres container (empty data volume).
-- Each business domain owns its own isolated database; no cross-domain joins.
CREATE DATABASE sellers_db;
CREATE DATABASE catalog_db;
CREATE DATABASE orders_db;
