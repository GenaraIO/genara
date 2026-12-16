import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { createClient } from '@libsql/client';

// Database env key of the SQLite plugin: the name in capitals, dashes as underscores, then _DATABASE_URL.
const buildEnvKey = (name: string): string => `${name.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

export const DATABASES: string[] = ['genara-db'];

const dataDir = (): string => process.env.GENARA_DATA_DIR ?? join(homedir(), '.genara', 'data');

// The studio package (GENARA_APP_DIR, set by its bin), next to the executable after a build, or the working tree during development.
function findMigrationsRoot(): string {
  const candidates = [process.env.GENARA_APP_DIR && join(process.env.GENARA_APP_DIR, 'databases'), join(dirname(process.execPath), 'app', 'databases')];
  return candidates.find((dir): dir is string => Boolean(dir) && existsSync(dir!)) ?? join(process.cwd(), 'databases');
}

// Every database file lives in the data folder; each migration runs once and is remembered in the file.
export async function prepareData(databases: string[]): Promise<void> {
  mkdirSync(dataDir(), { recursive: true });
  for (const name of databases) {
    const key = buildEnvKey(name);
    process.env[key] ??= `file:${join(dataDir(), `${name}.db`)}`;
    const folder = join(findMigrationsRoot(), name, 'prisma', 'migrations');
    if (!existsSync(folder)) continue;
    const client = createClient({ url: process.env[key]! });
    try {
      await client.execute('CREATE TABLE IF NOT EXISTS _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
      const done = new Set((await client.execute('SELECT name FROM _genara_migrations')).rows.map((row) => String(row.name)));
      const pending = readdirSync(folder, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !done.has(entry.name))
        .map((entry) => entry.name)
        .sort();
      for (const migration of pending) {
        await client.executeMultiple(readFileSync(join(folder, migration, 'migration.sql'), 'utf8'));
        await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [migration, new Date().toISOString()] });
      }
    } finally {
      client.close();
    }
  }
}
