import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, transitionStack } from '@genara-io/engine';
import { installAll, runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { Table } from '@genara-io/model';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { renderMigration } from '../src/migration';
import { buildMigrationName, renderTransition } from '../src/transition';

type ProjectSpecification = PluginContext['specData'];

const kind = { name: 'Kind', kind: 'string', members: [{ name: 'Login', value: 'login' }, { name: 'Logout', value: 'logout' }] };
const kindPlus = { ...kind, members: [...kind.members, { name: 'Reset', value: 'reset' }] };
const enums = { 'e-kind': kind };

const column = (name: string, extra: object = {}) => ({ id: `c-${name}`, name, type: 'text', ...extra });
const table = (name: string, columns: object[], extra: object = {}): Table =>
  ({ databaseId: 'd1', name, columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, ...columns], foreignKeys: [], ...extra }) as unknown as Table;

const users = table('users', [column('email')]);
const activity = table('activity', [column('kind', { enumId: 'e-kind' }), column('note', { nullable: true })]);
const before = { 't-users': users, 't-activity': activity };

// Runs 0_init for the old tables, puts one row into each, then the transition: the way a project that ran the first migration and syncs.
function migrate(oldTables: Record<string, Table>, newTables: Record<string, Table>, newEnums: object = enums): { db: Database; sql: string } {
  const db = new Database(':memory:');
  db.run(renderMigration(['d1'], oldTables, enums as never));
  if (oldTables['t-users']) db.run(`INSERT INTO users (id, email) VALUES ('u1', 'a@b.c')`);
  if (oldTables['t-activity']) db.run(`INSERT INTO activity (id, kind, note) VALUES ('a1', 'login', 'kept')`);
  const sql = renderTransition(['d1'], oldTables, newTables, enums as never, newEnums as never);
  if (sql !== '') db.run(sql);
  return { db, sql };
}

describe('renderTransition', () => {
  it('writes nothing when no table changed', () => {
    expect(renderTransition(['d1'], before, before, enums as never, enums as never)).toBe('');
  });

  it('creates a new table with its CHECK and drops a removed one', () => {
    const { db, sql } = migrate(before, { 't-activity': activity, 't-tags': table('tags', [column('label')]) });
    expect(sql).toContain('DROP TABLE "users"');
    expect(db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'users'`).all()).toHaveLength(0);
    expect(db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'tags'`).all()).toHaveLength(1);
  });

  it('keeps the data and the CHECK when a table is rebuilt for a NOT NULL change', () => {
    const stricter = table('activity', [column('kind', { enumId: 'e-kind' }), column('note')]);
    const { db, sql } = migrate(before, { ...before, 't-activity': stricter });
    expect(sql).toContain('RedefineTables');
    expect(db.query(`SELECT note FROM activity WHERE id = 'a1'`).get()).toEqual({ note: 'kept' });
    expect(() => db.run(`INSERT INTO activity (id, kind, note) VALUES ('a2', 'nope', 'x')`)).toThrow(/CHECK constraint/);
    expect(() => db.run(`INSERT INTO activity (id, kind, note) VALUES ('a3', 'logout', 'x')`)).not.toThrow();
  });

  it('keeps the data of a renamed column, because the id stays', () => {
    const renamed = table('activity', [column('kind', { enumId: 'e-kind' }), { ...column('note', { nullable: true }), name: 'comment' }]);
    const { db } = migrate(before, { ...before, 't-activity': renamed });
    expect(db.query(`SELECT comment FROM activity WHERE id = 'a1'`).get()).toEqual({ comment: 'kept' });
    expect(() => db.run(`INSERT INTO activity (id, kind) VALUES ('a2', 'nope')`)).toThrow(/CHECK constraint/);
  });

  it('keeps the data of a renamed table', () => {
    const { db } = migrate(before, { ...before, 't-users': { ...users, name: 'accounts' } });
    expect(db.query(`SELECT email FROM accounts WHERE id = 'u1'`).get()).toEqual({ email: 'a@b.c' });
  });

  it('keeps the data when only the case of a table and a column changes', () => {
    const { db } = migrate(before, { ...before, 't-users': { ...table('Users', [{ ...column('email'), name: 'eMail' }]) } });
    expect(db.query(`SELECT * FROM "Users"`).get()).toEqual({ id: 'u1', eMail: 'a@b.c' });
    expect(db.query(`SELECT name FROM sqlite_master WHERE type = 'table' AND lower(name) = 'users'`).all()).toEqual([{ name: 'Users' }]);
  });

  it('replaces a table by another one whose name differs only in case', () => {
    const { db } = migrate(before, { 't-activity': activity, 't-other': table('Users', [column('nick')]) });
    expect(db.query(`SELECT * FROM "Users"`).all()).toEqual([]);
  });

  it('widens the CHECK when an enum gains a member', () => {
    const { db } = migrate(before, before, { 'e-kind': kindPlus });
    expect(() => db.run(`INSERT INTO activity (id, kind, note) VALUES ('a2', 'reset', 'x')`)).not.toThrow();
    expect(() => db.run(`INSERT INTO activity (id, kind, note) VALUES ('a3', 'nope', 'x')`)).toThrow(/CHECK constraint/);
  });

  it('adds and drops an index without rebuilding the table', () => {
    const indexed = { ...users, indexes: [{ name: 'users_email_key', unique: true, columns: [{ columnId: 'c-email' }] }] } as unknown as Table;
    const added = migrate(before, { ...before, 't-users': indexed });
    expect(added.sql).not.toContain('RedefineTables');
    expect(() => added.db.run(`INSERT INTO users (id, email) VALUES ('u2', 'a@b.c')`)).toThrow(/UNIQUE/);
    const dropped = renderTransition(['d1'], { ...before, 't-users': indexed }, before, enums as never, enums as never);
    expect(dropped).toContain('DROP INDEX "users_email_key"');
  });

  it('rebuilds the table that points at a renamed column and keeps its foreign key', () => {
    const orders = table('orders', [column('user_id')], { foreignKeys: [{ columnIds: ['c-user_id'], targetTableId: 't-users', targetColumnIds: ['c-id'] }] });
    const old = { ...before, 't-orders': orders };
    const renamedKey = { ...users, columns: [{ id: 'c-id', name: 'user_key', type: 'uuid', primaryKey: true }, column('email')] } as unknown as Table;
    const db = new Database(':memory:');
    db.run(renderMigration(['d1'], old, enums as never));
    db.run(`INSERT INTO users (id, email) VALUES ('u1', 'a@b.c')`);
    db.run(`INSERT INTO orders (id, user_id) VALUES ('o1', 'u1')`);
    db.run(renderTransition(['d1'], old, { ...old, 't-users': renamedKey }, enums as never, enums as never));
    expect(db.query(`SELECT user_key FROM users`).get()).toEqual({ user_key: 'u1' });
    expect(db.query(`SELECT sql FROM sqlite_master WHERE name = 'orders'`).get()).toMatchObject({ sql: expect.stringContaining('REFERENCES "users" ("user_key")') });
    db.run('PRAGMA foreign_keys=ON');
    expect(() => db.run(`INSERT INTO orders (id, user_id) VALUES ('o2', 'nobody')`)).toThrow(/FOREIGN KEY/);
  });
});

describe('buildMigrationName', () => {
  it('is the same for the same step and sorts after an earlier one', () => {
    const first = buildMigrationName('2026-11-25T08:00:00.000Z', 'A');
    expect(first).toBe(buildMigrationName('2026-11-25T08:00:00.000Z', 'A'));
    expect(first).toMatch(/^20261125080000_genara_[0-9a-f]{8}$/);
    expect(buildMigrationName('2026-11-26T08:00:00.000Z', 'A') > first).toBe(true);
    expect(first > '0_init').toBe(true);
  });

  it('tells two different steps at the same time apart', () => {
    expect(buildMigrationName('2026-11-25T08:00:00.000Z', 'A')).not.toBe(buildMigrationName('2026-11-25T08:00:00.000Z', 'B'));
  });

  it('falls back to zeros for a time it cannot read', () => {
    expect(buildMigrationName('not a date', 'A')).toMatch(/^00000000000000_genara_/);
  });
});

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};
const now = new Date('2026-11-25T08:00:00.000Z');
const specOf = (tables: Record<string, Table>, updatedAt = now): ProjectSpecification =>
  ({ ...MINI_SPEC, updatedAt, databases: { d1: { name: 'appdb', engine: 'postgresql', createdAt: now, updatedAt: now } }, tables, enums }) as unknown as ProjectSpecification;
const plugins = () => [{ manifest: load(manifestJson), module }];
const step = (from: ProjectSpecification | null, to: ProjectSpecification) =>
  transitionStack({ before: from && installAll(from, plugins()), plugins: plugins(), services: [], spec: stubSpec(), specData: installAll(to, plugins()) });

describe('the plugin', () => {
  it('writes no migration in a render, so a sync never rewrites one the project ran', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, { plugins: plugins(), services: [], spec: stubSpec(), specData: specOf(before) });
    expect(result.errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('migration.sql'))).toBe(false);
    expect(store.read('databases/appdb/migrations/migration_lock.toml')).toContain('provider = "sqlite"');
  });

  it('appends 0_init when the project starts', async () => {
    const result = await step(null, specOf(before));
    expect(result.errors).toEqual([]);
    expect(result.files.map((file) => file.path)).toEqual(['databases/appdb/migrations/0_init/migration.sql']);
    expect(result.files[0]!.content).toContain('CHECK ("kind" IN');
  });

  it('appends nothing when a copy of the model only renewed its ids, and alters in place what changed besides', async () => {
    const renewed = JSON.parse(JSON.stringify(specOf(before)).replaceAll(/"(d1|[tce]-[\w]+)"/g, '"new-$1"')) as ProjectSpecification;
    expect(Object.keys(renewed.tables!)).toEqual(Object.keys(before).map((id) => `new-${id}`));
    expect(await step(specOf(before), renewed)).toMatchObject({ errors: [], files: [] });
    const users = Object.values(renewed.tables!).find((each) => each.name === 'users')!;
    users.columns.push({ id: 'c-extra', name: 'extra', type: 'text', nullable: true });
    const [migration] = (await step(specOf(before), renewed)).files;
    expect(migration!.content).toContain('"extra"');
    expect(migration!.content).not.toMatch(/DROP TABLE "(?!users")|CREATE TABLE "(?!new_users")/);
  });

  it('appends one migration for a step, named after the time of the spec, and none when nothing changed', async () => {
    const stricter = table('activity', [column('kind', { enumId: 'e-kind' }), column('note')]);
    const later = new Date('2026-11-26T09:30:00.000Z');
    const result = await step(specOf(before), specOf({ ...before, 't-activity': stricter }, later));
    expect(result.errors).toEqual([]);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]!.path).toMatch(/^databases\/appdb\/migrations\/20261126093000_genara_[0-9a-f]{8}\/migration\.sql$/);
    expect(result.files[0]!.content).toContain('CHECK ("kind" IN');
    expect((await step(specOf(before), specOf(before, later))).files).toEqual([]);
  });

  it('says what a step loses for good: on top of the migration and as a warning of the pull', async () => {
    const result = await step(specOf(before), specOf({ 't-users': table('users', [column('phone', { nullable: true })]) } as never, new Date('2026-11-26T09:30:00.000Z')));
    expect(result.errors).toEqual([]);
    const [migration] = result.files;
    const losses = [
      'You are about to drop the `activity` table. If the table is not empty, all the data it contains will be lost.',
      'You are about to drop the column `email` on the `users` table. All the data in the column will be lost.',
    ];
    expect(migration!.content).toStartWith(`/*\n  Warnings:\n\n${losses.map((loss) => `  - ${loss}\n`).join('')}\n*/\n`);
    expect(result.reports[manifestJson.id]!.log).toEqual(losses.map((loss) => `warn: ${migration!.path}: ${loss} Copy what you need above that statement before the migration runs.`));
  });

  it('warns of nothing when a column or a table is only renamed or added', async () => {
    const renamed = { ...before, 't-users': { ...before['t-users'], name: 'people', columns: [...before['t-users'].columns.map((each) => (each.id === 'c-email' ? { ...each, name: 'mail' } : each)), { id: 'c-extra', name: 'extra', type: 'text', nullable: true }] } } as unknown as Record<string, Table>;
    const result = await step(specOf(before), specOf(renamed, new Date('2026-11-26T09:30:00.000Z')));
    expect(result.files[0]!.content).not.toContain('Warnings:');
    expect(result.reports[manifestJson.id]!.log).toEqual([]);
  });

  it('creates every table of a database the plugin did not serve before', async () => {
    const later = specOf(before, new Date('2026-11-26T09:30:00.000Z'));
    const fresh = (await step(null, later)).files;
    const serveNone = (spec: ProjectSpecification) => ({ ...spec, plugins: spec.plugins!.map((entry) => ({ ...entry, appliesTo: [] })) });
    const from = installAll(specOf(before), plugins());
    for (const old of [specOf(before), serveNone(from)]) {
      const result = await transitionStack({ before: old, plugins: plugins(), services: [], spec: stubSpec(), specData: installAll(later, plugins()) });
      expect(result.errors).toEqual([]);
      expect(result.files).toEqual(fresh);
      expect(result.reports[manifestJson.id]!.log).toEqual([]);
    }
  });

  it('adds only the tables of a database that joins a shared file later', async () => {
    const tags = { ...table('tags', [column('label')]), databaseId: 'd2' } as Table;
    const two = specOf({ ...before, 't-tags': tags }, new Date('2026-11-26T09:30:00.000Z'));
    const spec = { ...two, databases: { ...two.databases, d2: { ...two.databases!.d1!, name: 'tagdb' } } } as ProjectSpecification;
    const now = installAll(spec, plugins());
    const configuration = { options: { groups: [{ name: 'shared', databaseIds: ['d1', 'd2'] }] } };
    const serve = (ids: string[]) => ({ ...now, plugins: now.plugins!.map((entry) => ({ ...entry, configuration, appliesTo: ids.map((id) => ({ type: 'database', id })) })) }) as ProjectSpecification;
    const result = await transitionStack({ before: serve(['d1']), plugins: plugins(), services: [], spec: stubSpec(), specData: serve(['d1', 'd2']) });
    expect(result.errors).toEqual([]);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]!.path).toContain('/20261126093000_genara_');
    expect(result.files[0]!.content.match(/CREATE TABLE "\w+"/g)).toEqual(['CREATE TABLE "tags"']);
  });
});
