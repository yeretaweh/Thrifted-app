/**
 * Starts a throwaway PostgreSQL (embedded binaries), applies the real
 * migrations with `prisma migrate deploy`, and seeds reference data
 * (categories, delivery options, promo codes, an admin). Set TEST_DATABASE_URL
 * to use an existing, empty database instead (e.g. a CI service container).
 */
import EmbeddedPostgres from 'embedded-postgres';
import { execSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const stateFile = join(root, '.test-db.json');

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer();
    s.listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

export default async function () {
  let url = process.env.TEST_DATABASE_URL;
  let state = {};
  if (!url) {
    const port = await freePort();
    const dir = mkdtempSync(join(tmpdir(), 'taweh-test-db-'));
    const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'test', password: 'test', port, persistent: false, onLog: () => {} });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('taweh_test');
    globalThis.__PG__ = pg;
    url = `postgresql://test:test@localhost:${port}/taweh_test`;
    state = { dir, port };
  }
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'test', SEED_DEMO_DATA: 'false', SEED_ADMIN_EMAIL: 'admin@test.local', SEED_ADMIN_PASSWORD: 'TestPassword123' };
  execSync('npx prisma migrate deploy', { cwd: root, env, stdio: 'pipe' });
  execSync('npx ts-node --transpile-only prisma/seed.ts', { cwd: root, env, stdio: 'pipe' });
  writeFileSync(stateFile, JSON.stringify({ url, ...state }));
}
