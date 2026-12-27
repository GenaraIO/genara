import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createClient } from '@libsql/client';
import { useDataDir } from './use-data-dir';

const { prepareData } = await import('../src/server/data');
const { backUpData, runLocked } = await import('../src/server/data-update');

const DATABASES = resolve(import.meta.dir, '../../../databases');
const MIGRATIONS = join(DATABASES, 'project-db/prisma/migrations');
const at = '2026-12-01T00:00:00.000Z';
// A start of genara in a process of its own, on the data folder and the migrations of the environment.
const START = `const { prepareData } = await import(${JSON.stringify(resolve(import.meta.dir, '../src/server/data.ts'))}); await prepareData();`;

let dir = '';
let app = '';
const appDirBefore = process.env.GENARA_APP_DIR;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genara-update-'));
  app = mkdtempSync(join(tmpdir(), 'genara-update-app-'));
  useDataDir(dir);
  // The migrations of this version, to which a test adds one.
  cpSync(DATABASES, join(app, 'databases'), { recursive: true });
  process.env.GENARA_APP_DIR = app;
});

afterAll(() => {
  if (appDirBefore === undefined) delete process.env.GENARA_APP_DIR;
  else process.env.GENARA_APP_DIR = appDirBefore;
});

const query = async (sql: string, file = join(dir, 'project-db.db')): Promise<unknown[][]> => {
  const client = createClient({ url: `file:${file}` });
  try {
    return (await client.execute(sql)).rows.map((row) => Object.values(row));
  } finally {
    client.close();
  }
};

const LATER = '99990101000000_later';
const addMigration = (sql: string): void => {
  const folder = join(app, 'databases/project-db/prisma/migrations', LATER);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'migration.sql'), sql);
};
const listTables = async (): Promise<string[]> => (await query("SELECT name FROM sqlite_master WHERE type = 'table'")).map(([name]) => String(name));
const listBackups = (): string[] => (existsSync(join(dir, 'backups')) ? readdirSync(join(dir, 'backups')).sort() : []);
const spawnStart = () => Bun.spawn([process.execPath, '-e', START], { env: { ...process.env }, stdout: 'pipe', stderr: 'pipe' });

async function writeProject(): Promise<void> {
  await prepareData();
  await query(`INSERT INTO project (id, name, created_at, updated_at) VALUES ('p1', 'Shop', '${at}', '${at}')`);
}

describe('the update of the local data', () => {
  it('takes a failed migration back whole, and the next start runs it', async () => {
    await writeProject();
    addMigration('PRAGMA foreign_keys=OFF;\nCREATE TABLE "later" (id TEXT);\nDROP TABLE "project";\nINSERT INTO "nowhere" VALUES (1);\nPRAGMA foreign_keys=ON;\n');
    await expect(prepareData()).rejects.toThrow('nowhere');
    expect(await query('SELECT id FROM project')).toEqual([['p1']]);
    expect(await listTables()).not.toContain('later');
    addMigration('CREATE TABLE "later" (id TEXT);\n');
    await prepareData();
    expect(await listTables()).toContain('later');
    expect(await query('SELECT id FROM project')).toEqual([['p1']]);
  });

  it('leaves the data as it was when the process is killed in the middle', async () => {
    await writeProject();
    // Counts for minutes after the table is gone, so the kill lands inside the migration.
    addMigration('DROP TABLE "project";\nCREATE TABLE "later" AS WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < 10000000000) SELECT count(*) AS n FROM n;\n');
    const start = spawnStart();
    for (let i = 0; i < 200 && !existsSync(join(dir, 'project-db.db-journal')); i++) await Bun.sleep(25);
    expect(existsSync(join(dir, 'project-db.db-journal'))).toBe(true);
    start.kill('SIGKILL');
    await start.exited;
    addMigration('CREATE TABLE "later" (id TEXT);\n');
    await prepareData();
    expect(await query('SELECT id FROM project')).toEqual([['p1']]);
    expect(await listTables()).toContain('later');
  });

  it('runs once when two processes start together', async () => {
    await writeProject();
    addMigration('CREATE TABLE "later" (id TEXT);\n');
    const starts = [spawnStart(), spawnStart(), spawnStart()];
    expect(await Promise.all(starts.map(async (start) => [await start.exited, (await new Response(start.stderr).text()).includes('Error')]))).toEqual([[0, false], [0, false], [0, false]]);
    expect(await query(`SELECT count(*) FROM _genara_migrations WHERE name = '${LATER}'`)).toEqual([[1]]);
    expect(listBackups()).toHaveLength(1);
  });

  it('copies all three databases before it changes one, and nothing for new or current data', async () => {
    await writeProject();
    await prepareData();
    expect(listBackups()).toEqual([]);
    addMigration('DELETE FROM "project";\n');
    await prepareData();
    const [backup] = listBackups();
    expect(readdirSync(join(dir, 'backups', backup!)).sort()).toEqual(['history-db.db', 'local-db.db', 'project-db.db']);
    expect(await query('SELECT id FROM project', join(dir, 'backups', backup!, 'project-db.db'))).toEqual([['p1']]);
    expect(await query('SELECT id FROM project')).toEqual([]);
  });

  it('keeps the three newest copies and what somebody else put there', async () => {
    await writeProject();
    mkdirSync(join(dir, 'backups', 'mine'), { recursive: true });
    const made: string[] = [];
    for (let i = 0; i < 4; i++) {
      made.push(await backUpData(dir, { 'project-db': process.env.PROJECT_DB_DATABASE_URL! }));
      await Bun.sleep(5);
    }
    expect(listBackups().map((name) => join(dir, 'backups', name))).toEqual([...made.slice(1), join(dir, 'backups', 'mine')]);
  });

  it('says that another process updates when it waited long enough', async () => {
    await runLocked(dir, async () => {
      await expect(runLocked(dir, async () => 'never', 100)).rejects.toThrow('another genara process is updating the local data');
    });
    expect(await runLocked(dir, async () => 'free again')).toBe('free again');
  });

  it('still turns the workflows of spec 12 into flows when the first start broke off after their tables were gone', async () => {
    const spec13 = readdirSync(MIGRATIONS).find((name) => name.endsWith('_genara_817c26dc'))!;
    const client = createClient({ url: process.env.PROJECT_DB_DATABASE_URL! });
    await client.execute('CREATE TABLE _genara_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    for (const name of readdirSync(MIGRATIONS).filter((entry) => entry < spec13).sort()) {
      await client.executeMultiple(readFileSync(join(MIGRATIONS, name, 'migration.sql'), 'utf8'));
      await client.execute({ sql: 'INSERT INTO _genara_migrations (name, applied_at) VALUES (?, ?)', args: [name, at] });
    }
    await client.executeMultiple(`INSERT INTO project (id, name, slug, folder_path, created_at, updated_at) VALUES ('p1', 'Shop', 'shop', '/tmp/shop', '${at}', '${at}');
      INSERT INTO service (id, project_id, name, created_at, updated_at) VALUES ('s1', 'p1', 'web', '${at}', '${at}');
      INSERT INTO endpoint (id, project_id, service_id, name, method, path, allowed_roles, created_at, updated_at) VALUES ('e1', 'p1', 's1', 'page', 'GET', '/', '["admin"]', '${at}', '${at}');`);
    client.close();
    addMigration('INSERT INTO "nowhere" VALUES (1);\n');
    await expect(prepareData()).rejects.toThrow('nowhere');
    expect(await listTables()).not.toContain('workflow');
    expect(await query('SELECT count(*) FROM connection')).toEqual([[0]]);
    rmSync(join(app, 'databases/project-db/prisma/migrations', LATER), { recursive: true });
    await prepareData();
    expect(await query("SELECT to_id FROM connection WHERE from_type = 'actor'")).toEqual([['e1']]);
    expect(await query("SELECT role FROM actor WHERE identity = 'role'")).toEqual([['admin']]);
    expect(await listTables()).not.toContain('_genara_spec12');
  });
});
