import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';
import { readLegacyProjects, writeSpec13 } from './spec-13';

// Database env key of the SQLite plugin: the name in capitals, dashes as underscores, then _DATABASE_URL.
const buildEnvKey = (name: string): string => `${name.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

export const DATABASES: string[] = ['genara-db'];

const dataDir = (): string => process.env.GENARA_DATA_DIR ?? join(homedir(), '.genara', 'data');

// The first databases/ folder from the working directory upward: the dev server runs in frontend/, the folder is at the root.
function findDatabasesUpward(start = process.cwd()): string | null {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, 'databases'))) return join(dir, 'databases');
    if (dirname(dir) === dir) return null;
  }
}

// GENARA_APP_DIR (local-workspace sets it to its shipped web app), the checkout this file lives in, or upward from the working
// directory: the dev server runs in frontend/, the folder is at the root.
function findMigrationsRoot(): string {
  const candidates = [process.env.GENARA_APP_DIR && join(process.env.GENARA_APP_DIR, 'databases'), join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'databases')];
  return candidates.find((dir): dir is string => Boolean(dir) && existsSync(dir!)) ?? findDatabasesUpward() ?? join(process.cwd(), 'databases');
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
      // A database still on spec 12 is read before the migration that drops its workflows and converted after it.
      const legacy = pending.length > 0 ? await readLegacyProjects(client) : undefined;
      for (const migration of pending) {
        await client.executeMultiple(readFileSync(join(folder, migration, 'migration.sql'), 'utf8'));
        await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [migration, new Date().toISOString()] });
      }
      if (legacy && (await readLegacyProjects(client)) === undefined) {
        for (const line of await writeSpec13(client, legacy)) console.log(`spec 13: ${line}`);
      }
    } finally {
      client.close();
    }
  }
}
