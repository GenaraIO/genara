import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type Client, type Transaction } from '@libsql/client';
import { fileOf, quote } from './split-db';

/** Milliseconds a start waits for the update another process runs. */
const UPDATE_WAIT = 60_000;
const KEPT_BACKUPS = 3;

const isBusy = (error: unknown): boolean => String((error as { code?: unknown }).code).startsWith('SQLITE_BUSY');

/** Runs `work` in one process at a time. The lock is a write transaction on a file of its own: it ends with its process, however that ends. */
export async function runLocked<T>(dir: string, work: () => Promise<T>, wait = UPDATE_WAIT): Promise<T> {
  const client = createClient({ url: `file:${join(dir, 'update.lock')}`, timeout: 0 });
  const deadline = Date.now() + wait;
  let lock: Transaction | undefined;
  try {
    while (!lock) {
      try {
        lock = await client.transaction('write');
      } catch (error) {
        if (!isBusy(error)) throw error;
        if (Date.now() > deadline) throw new Error('another genara process is updating the local data; run this again when it is done');
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    }
    return await work();
  } finally {
    lock?.close();
    client.close();
  }
}

/** Copies the databases as they are into `<dir>/backups/<time>` and keeps the newest copies. Returns the folder; it appears only when it is complete. */
export async function backUpData(dir: string, urls: Record<string, string>): Promise<string> {
  const backups = join(dir, 'backups');
  const target = join(backups, new Date().toISOString().replaceAll(':', '-'));
  const part = `${target}.part`;
  mkdirSync(part, { recursive: true });
  try {
    for (const [name, url] of Object.entries(urls)) {
      const file = fileOf(url);
      if (!file || !existsSync(file)) continue;
      const client = createClient({ url });
      try {
        await client.execute(`VACUUM INTO ${quote(join(part, `${name}.db`))}`);
      } finally {
        client.close();
      }
    }
    renameSync(part, target);
  } finally {
    rmSync(part, { recursive: true, force: true });
  }
  // Accepts the folders named by a time above, as 2026-12-27T05-30-00.000Z, and no other file somebody put there.
  const old = readdirSync(backups).filter((entry) => /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d\.\d{3}Z$/.test(entry)).sort().slice(0, -KEPT_BACKUPS);
  for (const entry of old) rmSync(join(backups, entry), { recursive: true });
  return target;
}

/** Runs one migration and remembers it, both or neither: a process that ends in between leaves the database as it was. */
export async function applyMigration(client: Client, name: string, sql: string): Promise<void> {
  // Matches the line a table rebuild switches the foreign keys off with; inside a transaction that line does nothing.
  const isRebuild = /^PRAGMA foreign_keys\s*=\s*OFF/im.test(sql);
  if (isRebuild) await client.execute('PRAGMA foreign_keys=OFF');
  try {
    await client.executeMultiple(`BEGIN IMMEDIATE;\n${sql}\nINSERT INTO _genara_migrations (name, applied_at) VALUES (${quote(name)}, ${quote(new Date().toISOString())});\nCOMMIT;`);
  } finally {
    if (isRebuild) await client.execute('PRAGMA foreign_keys=ON');
  }
}
