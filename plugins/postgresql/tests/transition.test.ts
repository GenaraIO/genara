import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, transitionStack } from '@genara-io/engine';
import { installAll, runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { Table } from '@genara-io/model';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { buildMigrationName, renderTransition } from '../src/transition';

type ProjectSpecification = PluginContext['specData'];

// The statements below were run against PostgreSQL (PGlite 0.6.3) with rows in the tables; the result matched a fresh 0_init.
const kind = { name: 'Kind', kind: 'string', members: [{ name: 'Login', value: 'login' }, { name: 'Logout', value: 'logout' }] };
const level = { name: 'Level', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }, { name: 'Top', value: 3 }] };
const enums = { 'e-kind': kind, 'e-level': level };

const column = (name: string, extra: object = {}) => ({ id: `c-${name}`, name, type: 'text', ...extra });
const table = (name: string, columns: object[], extra: object = {}): Table =>
  ({ databaseId: 'd1', name, columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, ...columns], foreignKeys: [], ...extra }) as unknown as Table;

const users = table('users', [column('email'), column('nick', { nullable: true })], { description: 'People' });
const activityColumns = [column('kind', { enumId: 'e-kind', default: "'login'" }), column('note', { nullable: true }), column('level', { type: 'integer', enumId: 'e-level', enumValues: [1, 2] })];
const activity = table('activity', activityColumns);
const orders = table('orders', [column('user_id', { type: 'uuid' })], { foreignKeys: [{ columnIds: ['c-user_id'], targetTableId: 't-users', targetColumnIds: ['c-id'] }] });
const before = { 't-users': users, 't-activity': activity, 't-orders': orders };

const diff = (now: Record<string, Table>, newEnums: object = enums, old: Record<string, Table> = before, oldEnums: object = enums) => renderTransition(['d1'], old, now, oldEnums as never, newEnums as never);

describe('renderTransition', () => {
  it('writes nothing when no table changed', () => {
    expect(diff(before)).toBe('');
  });

  it('creates everything on an empty start and drops a table with its foreign keys first', () => {
    const fresh = diff(before, enums, {});
    expect(fresh).toContain('CREATE TYPE "Kind" AS ENUM');
    expect(fresh).toContain('CREATE TABLE "users"');
    expect(fresh).toContain(`COMMENT ON TABLE "users" IS 'People';`);
    expect(fresh).toContain('ADD CONSTRAINT "orders_user_id_fkey"');
    const sql = diff({ 't-activity': activity, 't-orders': { ...orders, foreignKeys: [] } });
    expect(sql.indexOf('DROP CONSTRAINT "orders_user_id_fkey"')).toBeLessThan(sql.indexOf('DROP TABLE "users"'));
  });

  it('alters a column in place: NOT NULL, type, default', () => {
    const sql = diff({ ...before, 't-users': table('users', [column('email', { default: "'x'" }), column('nick', { type: 'integer' })], { description: 'People' }) });
    expect(sql).toContain('ALTER TABLE "users" ALTER COLUMN "nick" SET DATA TYPE INTEGER USING ("nick"::INTEGER);');
    expect(sql).toContain('ALTER TABLE "users" ALTER COLUMN "nick" SET NOT NULL;');
    expect(sql).toContain(`ALTER TABLE "users" ALTER COLUMN "email" SET DEFAULT 'x';`);
    expect(diff(before, enums, { ...before, 't-users': table('users', [column('email', { default: "'x'" }), column('nick', { nullable: true })], { description: 'People' }) })).toContain(
      'ALTER TABLE "users" ALTER COLUMN "email" DROP DEFAULT;',
    );
  });

  it('renames a table and a column when only the case changes', () => {
    const sql = diff({ ...before, 't-users': table('Users', [{ ...column('email'), name: 'eMail' }, column('nick', { nullable: true })], { description: 'People' }) });
    expect(sql).toContain('ALTER TABLE "users" RENAME TO "Users";');
    expect(sql).toContain('ALTER TABLE "Users" RENAME COLUMN "email" TO "eMail";');
    expect(sql).not.toContain('DROP TABLE');
    expect(sql).not.toContain('DROP COLUMN');
  });

  it('renames a column by its id, and swaps two names through a parking name', () => {
    expect(diff({ ...before, 't-users': table('users', [{ ...column('email'), name: 'mail' }, column('nick', { nullable: true })], { description: 'People' }) })).toContain('RENAME COLUMN "email" TO "mail";');
    const swap = diff({ ...before, 't-users': table('users', [{ ...column('email'), name: 'nick' }, { ...column('nick', { nullable: true }), name: 'email' }], { description: 'People' }) });
    expect(swap).toContain('RENAME COLUMN "email" TO "_genara_rename_0";');
    expect(swap).toContain('RENAME COLUMN "_genara_rename_1" TO "email";');
  });

  it('renames a table and its key, and swaps two tables', () => {
    const sql = diff({ ...before, 't-users': { ...users, name: 'accounts' } });
    expect(sql).toContain('ALTER TABLE "users" RENAME TO "accounts";');
    expect(sql).toContain('ALTER INDEX "users_pkey" RENAME TO "accounts_pkey";');
    expect(sql).toContain('REFERENCES "accounts"("id")');
    const swap = diff({ ...before, 't-users': { ...users, name: 'orders' }, 't-orders': { ...orders, name: 'users' } });
    expect(swap).toContain('ALTER TABLE "orders" RENAME TO "_genara_rename_1";');
    expect(swap).toContain('ALTER INDEX "_genara_rename_0" RENAME TO "orders_pkey";');
  });

  it('moves the columns of a changed enum type to the new type and drops the old one', () => {
    const sql = diff(before, { ...enums, 'e-kind': { ...kind, members: [...kind.members, { name: 'Reset', value: 'reset' }] } });
    expect(sql).toContain('ALTER TYPE "Kind" RENAME TO "Kind_old";');
    expect(sql).toContain(`CREATE TYPE "Kind" AS ENUM ('login', 'logout', 'reset');`);
    expect(sql).toContain('ALTER TABLE "activity" ALTER COLUMN "kind" DROP DEFAULT;');
    expect(sql).toContain('ALTER TABLE "activity" ALTER COLUMN "kind" SET DATA TYPE "Kind" USING ("kind"::text::"Kind");');
    expect(sql).toContain(`ALTER TABLE "activity" ALTER COLUMN "kind" SET DEFAULT 'login';`);
    expect(sql.trimEnd().endsWith('DROP TYPE "Kind_old";')).toBe(true);
  });

  it('casts a list column of an enum through text[] and drops an enum no column uses', () => {
    const tags = (enumId?: string) => table('users', [column('email'), column('nick', { nullable: true }), column('kinds', { listType: 'genara/postgresql/array', ...(enumId ? { enumId } : {}) })], { description: 'People' });
    expect(diff({ ...before, 't-users': tags('e-kind') }, enums, { ...before, 't-users': tags() })).toContain('USING ("kinds"::text[]::"Kind"[]);');
    expect(diff({ 't-users': users }, enums)).toContain('DROP TYPE "Kind";');
  });

  it('replaces the CHECK of a number enum when its values change', () => {
    const sql = diff({ ...before, 't-activity': table('activity', [...activityColumns.slice(0, 2), column('level', { type: 'integer', enumId: 'e-level' })]) });
    expect(sql).toContain('ALTER TABLE "activity" DROP CONSTRAINT "activity_level_check";');
    expect(sql).toContain('ALTER TABLE "activity" ADD CONSTRAINT "activity_level_check" CHECK ("level" IN (1, 2, 3));');
  });

  it('drops and re-adds a key and the foreign keys that point at it', () => {
    const keyed = { ...users, columns: [{ id: 'c-id', name: 'id', type: 'uuid' }, column('email', { primaryKey: true }), column('nick', { nullable: true })] } as unknown as Table;
    const byMail = table('orders', [column('user_id')], { foreignKeys: [{ columnIds: ['c-user_id'], targetTableId: 't-users', targetColumnIds: ['c-email'] }] });
    const sql = diff({ ...before, 't-users': keyed, 't-orders': byMail });
    expect(sql.indexOf('DROP CONSTRAINT "orders_user_id_fkey"')).toBeLessThan(sql.indexOf('DROP CONSTRAINT "users_pkey"'));
    expect(sql).toContain('ALTER TABLE "users" ADD CONSTRAINT "users_pkey" PRIMARY KEY ("email");');
    expect(sql.indexOf('PRIMARY KEY ("email")')).toBeLessThan(sql.indexOf('REFERENCES "users"("email")'));
  });

  it('drops an index before its column, adds new columns and indexes, and keeps an unchanged index', () => {
    const indexed = { ...users, indexes: [{ name: 'users_email_key', unique: true, columns: [{ columnId: 'c-email' }] }] } as unknown as Table;
    expect(diff({ ...before, 't-users': indexed })).toContain('CREATE UNIQUE INDEX "users_email_key" ON "users"("email");');
    const dropped = diff({ ...before, 't-users': table('users', [column('nick', { nullable: true })], { description: 'People' }) }, enums, { ...before, 't-users': indexed });
    expect(dropped.indexOf('DROP INDEX "users_email_key";')).toBeLessThan(dropped.indexOf('DROP COLUMN "email";'));
    const added = diff({ ...before, 't-users': { ...indexed, columns: [...indexed.columns, column('score', { type: 'integer', default: '0' })] } as Table }, enums, { ...before, 't-users': indexed });
    expect(added).toContain('ALTER TABLE "users" ADD COLUMN "score" INTEGER NOT NULL DEFAULT 0;');
    expect(added).not.toContain('users_email_key');
  });

  it('sets, changes and clears comments', () => {
    const sql = diff({ ...before, 't-users': table('users', [column('email', { description: "it's" }), column('nick', { nullable: true })]) });
    expect(sql).toContain(`COMMENT ON COLUMN "users"."email" IS 'it''s';`);
    expect(sql).toContain('COMMENT ON TABLE "users" IS NULL;');
  });
});

describe('buildMigrationName', () => {
  it('is the same for the same step and sorts after an earlier one', () => {
    const first = buildMigrationName('2026-11-25T08:00:00.000Z', 'A');
    expect(first).toBe(buildMigrationName('2026-11-25T08:00:00.000Z', 'A'));
    // Exactly the 14 digits of the time, then _genara_ and 8 hex digits.
    expect(first).toMatch(/^20261125080000_genara_[0-9a-f]{8}$/);
    expect(buildMigrationName('2026-11-26T08:00:00.000Z', 'A') > first).toBe(true);
    expect(first > '0_init').toBe(true);
    expect(buildMigrationName('2026-11-25T08:00:00.000Z', 'B')).not.toBe(first);
  });

  it('falls back to zeros for a time it cannot read', () => {
    // A name that starts with 14 zeros.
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
const step = (from: ProjectSpecification | null, to: ProjectSpecification) => transitionStack({ before: from && installAll(from, plugins()), plugins: plugins(), services: [], spec: stubSpec(), specData: installAll(to, plugins()) });

describe('the plugin', () => {
  it('writes no migration in a render, so a sync never rewrites one the project ran', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, { plugins: plugins(), services: [], spec: stubSpec(), specData: specOf(before) });
    expect(result.errors).toEqual([]);
    expect(store.list().some((path) => path.endsWith('migration.sql'))).toBe(false);
    expect(store.read('databases/appdb/migrations/migration_lock.toml')).toContain('provider = "postgresql"');
  });

  it('appends 0_init when the project starts', async () => {
    const result = await step(null, specOf(before));
    expect(result.errors).toEqual([]);
    expect(result.files.map((file) => file.path)).toEqual(['databases/appdb/migrations/0_init/migration.sql']);
    expect(result.files[0]!.content).toContain('CREATE TYPE "Kind"');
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
    const later = new Date('2026-11-26T09:30:00.000Z');
    const result = await step(specOf(before), specOf({ ...before, 't-activity': table('activity', [...activityColumns.slice(0, 1), column('note'), activityColumns[2]!]) }, later));
    expect(result.errors).toEqual([]);
    expect(result.files).toHaveLength(1);
    // Only a folder of the step time plus 8 hex digits, holding migration.sql.
    expect(result.files[0]!.path).toMatch(/^databases\/appdb\/migrations\/20261126093000_genara_[0-9a-f]{8}\/migration\.sql$/);
    expect(result.files[0]!.content).toContain('ALTER COLUMN "note" SET NOT NULL');
    expect((await step(specOf(before), specOf(before, later))).files).toEqual([]);
  });

  it('says what a step loses for good: on top of the migration and as a warning of the pull', async () => {
    const result = await step(specOf(before), specOf({ 't-users': table('users', [column('phone', { nullable: true })]) } as never, new Date('2026-11-26T09:30:00.000Z')));
    expect(result.errors).toEqual([]);
    const [migration] = result.files;
    const losses = [
      'You are about to drop the `activity` table. If the table is not empty, all the data it contains will be lost.',
      'You are about to drop the `orders` table. If the table is not empty, all the data it contains will be lost.',
      'You are about to drop the column `email` on the `users` table. All the data in the column will be lost.',
      'You are about to drop the column `nick` on the `users` table. All the data in the column will be lost.',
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

  // Run against PostgreSQL 16 with rows: the values stay, a value outside the list is refused.
  describe('an enum with a value Prisma cannot name', () => {
    const event = { name: 'Event', kind: 'string', members: [{ name: 'Paid', value: 'order.paid' }, { name: 'Open', value: 'open' }] };
    const tables = { 't-log': table('log', [column('event', { enumId: 'e-event', default: "'open'" }), column('events', { enumId: 'e-event', listType: 'genara/postgresql/array' })]) };
    const later = new Date('2026-11-26T09:30:00.000Z');
    const spec = (updatedAt = now) => installAll({ ...specOf(tables, updatedAt), enums: { 'e-event': event } } as never, plugins());
    const pin = (from: ProjectSpecification, pins: Record<string, string>) =>
      ({ ...from, plugins: [...from.plugins!.map((entry) => ({ ...entry, version: pins[entry.id] ?? entry.version })), ...(pins['genara/prisma'] ? [{ id: 'genara/prisma', version: pins['genara/prisma'] }] : [])] }) as ProjectSpecification;
    const run = (from: ProjectSpecification | null, to: ProjectSpecification) => transitionStack({ before: from, plugins: plugins(), services: [], spec: stubSpec(), specData: to });

    it('becomes text with a CHECK in the step that lifts the last older plugin', async () => {
      const [migration, ...others] = (await run(pin(spec(), { 'genara/postgresql': '2.23.0' }), spec(later))).files;
      expect(others).toEqual([]);
      expect(migration!.content).toBe(`-- AlterTable
ALTER TABLE "log" ALTER COLUMN "event" DROP DEFAULT;
ALTER TABLE "log" ALTER COLUMN "event" SET DATA TYPE TEXT USING ("event"::text::TEXT);
ALTER TABLE "log" ALTER COLUMN "event" SET DEFAULT 'open';
ALTER TABLE "log" ALTER COLUMN "events" SET DATA TYPE TEXT[] USING ("events"::text[]::TEXT[]);

-- AlterTable
ALTER TABLE "log" ADD CONSTRAINT "log_event_check" CHECK ("event" IN ('order.paid', 'open'));
ALTER TABLE "log" ADD CONSTRAINT "log_events_check" CHECK ("events" <@ ARRAY['order.paid', 'open']::TEXT[]);

-- DropEnum
DROP TYPE "Event";
`);
    });

    it('stays a type of the database while the pinned client is older, and writes nothing twice', async () => {
      const old = { 'genara/postgresql': '2.23.0', 'genara/prisma': '4.37.0' };
      expect((await run(pin(spec(), old), pin(spec(later), { 'genara/prisma': '4.37.0' }))).files).toEqual([]);
      expect((await run(pin(spec(), { 'genara/prisma': '4.37.0' }), pin(spec(later), { 'genara/prisma': '4.38.0' }))).files).toHaveLength(1);
      expect((await run(spec(), spec(later))).files).toEqual([]);
    });
  });
});
