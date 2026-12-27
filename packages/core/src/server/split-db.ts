import { existsSync, linkSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createClient, type Client } from '@libsql/client';

// Until 2026-12 one file, genara-db.db, held everything. The model is now project-db, the history history-db, and what only
// this computer knows local-db. project-db continues the migrations of genara-db, so an old file of any age comes along.

const FILE = 'file:';

export const quote = (text: string): string => `'${text.replace(/'/g, "''")}'`;

export const fileOf = (url: string): string | null => (url.startsWith(FILE) ? url.slice(FILE.length) : null);

export const hasTable = async (client: Client, name: string): Promise<boolean> =>
  (await client.execute({ sql: "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", args: [name] })).rows.length > 0;

/**
 * Starts project-db as a copy of genara-db when there is only that one. The old file stays as it is, a backup.
 * Returns the old file it copied, or null when there was nothing to do.
 */
export async function copyGenaraDb(projectUrl: string): Promise<string | null> {
  const target = fileOf(projectUrl);
  if (!target || existsSync(target)) return null;
  const old = fileOf(process.env.GENARA_DB_DATABASE_URL ?? `${FILE}${join(dirname(target), 'genara-db.db')}`);
  if (!old || !existsSync(old)) return null;
  const part = `${target}.${process.pid}.part`;
  rmSync(part, { force: true });
  const client = createClient({ url: `${FILE}${old}` });
  try {
    if (!(await hasTable(client, 'project'))) return null;
    // One consistent file, whatever still sits in the write-ahead log of the old one.
    await client.execute(`VACUUM INTO ${quote(part)}`);
  } finally {
    client.close();
  }
  try {
    // A link refuses an existing target: a second program starting at the same time keeps the copy the first one made.
    linkSync(part, target);
    return old;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return null;
    throw error;
  } finally {
    rmSync(part, { force: true });
  }
}

type Move = { from: string; database: 'history' | 'local'; to: string; key: string; columns: Record<string, string> };

const same = (...names: string[]): Record<string, string> => Object.fromEntries(names.map((name) => [name, name]));

const MOVES: Move[] = [
  {
    from: 'entity_version',
    database: 'history',
    to: 'entity_version',
    key: 'id',
    columns: same('id', 'project_id', 'entity_type', 'entity_id', 'version', 'kind', 'state', 'delta', 'action', 'actor_id', 'personal_access_token', 'entity_name', 'reverted_to_version', 'correlation_id', 'event_id', 'diff', 'created_at'),
  },
  { from: 'local_plugin', database: 'local', to: 'local_plugin', key: 'id', columns: same('id', 'path', 'kind', 'plugin_id', 'created_at') },
  { from: 'project', database: 'local', to: 'project_folder', key: 'project_id', columns: { project_id: 'id', path: 'folder_path' } },
];

/**
 * Copies the history, the local plugins and the project folders out of a project-db that still holds them, before the
 * migration that drops them runs. Refuses to go on while a row is missing on the other side; a repeated run adds nothing.
 */
export async function moveOutOfProjectDb(project: Client, urls: { history: string; local: string }): Promise<void> {
  if (!(await hasTable(project, 'entity_version'))) return;
  const files = { history: fileOf(urls.history), local: fileOf(urls.local) };
  if (!files.history || !files.local) throw new Error('history-db and local-db must be files to take over the rows of genara-db');
  await project.executeMultiple(`ATTACH ${quote(files.history)} AS history; ATTACH ${quote(files.local)} AS local;`);
  try {
    for (const { from, database, to, key, columns } of MOVES) {
      const target = `${database}."${to}"`;
      const names = Object.keys(columns).map((name) => `"${name}"`).join(', ');
      const values = Object.values(columns).map((name) => `"${name}"`).join(', ');
      await project.execute(`INSERT OR IGNORE INTO ${target} (${names}) SELECT ${values} FROM main."${from}"`);
      const [row] = (await project.execute(`SELECT count(*) AS missing FROM main."${from}" WHERE "${columns[key]}" NOT IN (SELECT "${key}" FROM ${target})`)).rows;
      if (Number(row!.missing) > 0) throw new Error(`${String(row!.missing)} row(s) of ${from} did not arrive in ${database}-db; nothing was dropped`);
    }
  } finally {
    await project.executeMultiple('DETACH history; DETACH local;');
  }
}

/** Copies the short name of every project into local-db while project-db still has the column; a repeated run adds nothing. */
export async function moveSlugsOutOfProjectDb(project: Client, localUrl: string): Promise<void> {
  if (!(await project.execute('PRAGMA table_info("project")')).rows.some((row) => row.name === 'slug')) return;
  const local = fileOf(localUrl);
  if (!local) throw new Error('local-db must be a file to take over the short names of project-db');
  await project.execute(`ATTACH ${quote(local)} AS local`);
  try {
    await project.execute('INSERT INTO local.project_slug (project_id, slug) SELECT id, slug FROM main.project WHERE true ON CONFLICT (project_id) DO UPDATE SET slug = excluded.slug');
    const [row] = (await project.execute('SELECT count(*) AS missing FROM main.project WHERE id NOT IN (SELECT project_id FROM local.project_slug)')).rows;
    if (Number(row!.missing) > 0) throw new Error(`${String(row!.missing)} short name(s) did not arrive in local-db; nothing was dropped`);
  } finally {
    await project.execute('DETACH local');
  }
}
