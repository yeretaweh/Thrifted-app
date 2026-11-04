/**
 * Runs a real PostgreSQL server for local development without Docker or root
 * access, using the `embedded-postgres` binaries. Data persists in `.local-db/`.
 *
 *   npm run db:local          # then, in another terminal: npm run db:migrate && npm run db:seed
 *
 * Production and CI should point DATABASE_URL at a managed PostgreSQL instead.
 */
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.LOCAL_DB_PORT ?? 5433);
const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.local-db');

const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'taweh', password: 'taweh', port, persistent: true, onLog: () => undefined });
if (!existsSync(join(dir, 'PG_VERSION'))) await pg.initialise();
await pg.start();
for (const name of ['taweh', 'taweh_test']) {
  try {
    await pg.createDatabase(name);
  } catch {
    // Already exists.
  }
}
console.log(`PostgreSQL ready on port ${port}`);
console.log(`  DATABASE_URL=postgresql://taweh:${POSTGRES_PASSWORD}@localhost:${port}/taweh`);
const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
