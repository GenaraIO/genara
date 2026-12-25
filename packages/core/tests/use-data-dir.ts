import { join } from 'node:path';

/** Points the three local databases at files in `dir`. The variables outlive a test file, so every one sets them. */
export function useDataDir(dir: string): void {
  process.env.GENARA_DATA_DIR = dir;
  for (const name of ['project-db', 'history-db', 'local-db']) process.env[`${name.toUpperCase().replace('-', '_')}_DATABASE_URL`] = `file:${join(dir, `${name}.db`)}`;
  delete process.env.GENARA_DB_DATABASE_URL;
}
