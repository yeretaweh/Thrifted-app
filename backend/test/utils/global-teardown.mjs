import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default async function () {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  if (globalThis.__PG__) await globalThis.__PG__.stop();
  rmSync(join(root, '.test-db.json'), { force: true });
}
