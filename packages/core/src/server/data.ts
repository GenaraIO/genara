import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type Client } from '@libsql/client';
import { databaseUrlKey, LOCK_WAIT } from '../db';
import { applyMigration, backUpData, runLocked } from './data-update';
import { copyGenaraDb, hasTable, moveOutOfProjectDb, moveSlugsOutOfProjectDb } from './split-db';
import { convertRememberedProjects, hasRememberedProjects, rememberLegacyProjects } from './spec-13';
import { convertRememberedPlugins, hasRememberedPlugins, rememberPlugins } from './spec-14';

// project-db comes last: what it held before the split moves into the other two before its migrations drop it.
const DATABASES: string[] = ['history-db', 'local-db', 'project-db'];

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

const readUrl = (name: string): string => process.env[databaseUrlKey(name)]!;

async function useDatabase<T>(name: string, work: (client: Client) => Promise<T>): Promise<T> {
  const client = createClient({ url: readUrl(name), timeout: LOCK_WAIT });
  try {
    return await work(client);
  } finally {
    client.close();
  }
}

const readApplied = async (client: Client): Promise<Set<string>> =>
  new Set((await hasTable(client, '_genara_migrations')) ? (await client.execute('SELECT name FROM _genara_migrations')).rows.map((row) => String(row.name)) : []);

const findMigrations = (name: string): string => join(findMigrationsRoot(), name, 'prisma', 'migrations');

async function findPending(client: Client, name: string): Promise<string[]> {
  const folder = findMigrations(name);
  if (!existsSync(folder)) return [];
  const done = await readApplied(client);
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !done.has(entry.name))
    .map((entry) => entry.name)
    .sort();
}

async function isUpToDate(): Promise<boolean> {
  for (const name of DATABASES) {
    if (await useDatabase(name, async (client) => (await findPending(client, name)).length > 0 || (await hasRememberedProjects(client)) || (await hasRememberedPlugins(client)))) return false;
  }
  return true;
}

// Each migration runs once and is remembered in the file. A start that broke off is finished by the next one.
async function updateDatabase(client: Client, name: string): Promise<void> {
  const pending = await findPending(client, name);
  await client.execute('CREATE TABLE IF NOT EXISTS _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  if (name === 'project-db' && pending.length > 0) {
    await moveOutOfProjectDb(client, { history: readUrl('history-db'), local: readUrl('local-db') });
    // A database still on spec 12 is read before the migration that drops its workflows and converted after it.
    await rememberLegacyProjects(client);
  }
  for (const migration of pending) {
    // The short names came with one migration of project-db and leave with a later one: local-db takes them before each.
    if (name === 'project-db') {
      await moveSlugsOutOfProjectDb(client, readUrl('local-db'));
      await rememberPlugins(client);
    }
    await applyMigration(client, migration, readFileSync(join(findMigrations(name), migration, 'migration.sql'), 'utf8'));
  }
  for (const line of await convertRememberedProjects(client)) console.error(`spec 13: ${line}`);
  // After spec 13: which events a broker serves follows from the connections written there.
  for (const line of await convertRememberedPlugins(client)) console.error(`spec 14: ${line}`);
}

/** Brings the databases in the data folder to this version: one process at a time, after a copy of what is there. */
export async function prepareData(): Promise<void> {
  mkdirSync(dataDir(), { recursive: true });
  for (const name of DATABASES) process.env[databaseUrlKey(name)] ??= `file:${join(dataDir(), `${name}.db`)}`;
  const old = await copyGenaraDb(readUrl('project-db'));
  if (old) console.error(`genara: ${old} is now project-db, history-db and local-db next to it; the old file stays as a backup`);
  if (await isUpToDate()) return;
  await runLocked(dataDir(), async () => {
    // The process this one waited for may have done it.
    if (await isUpToDate()) return;
    if (await useDatabase('project-db', async (client) => (await readApplied(client)).size > 0)) {
      const backup = await backUpData(dataDir(), Object.fromEntries(DATABASES.map((name) => [name, readUrl(name)])));
      console.error(`genara: updating the local data; ${backup} keeps it as it was, for an older genara`);
    }
    for (const name of DATABASES) await useDatabase(name, (client) => updateDatabase(client, name));
  });
}
