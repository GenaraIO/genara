import { Database } from 'bun:sqlite';
import { describe, expect, it } from 'bun:test';
import type { Table } from '@genara-io/model';
import { renderMigration } from '../src/migration';

// Each fixture is a schema the tests of renderSchema also use; the expected text is what
// `prisma migrate diff --from-empty --to-schema --script` (Prisma 7.10.1, SQLite) wrote for it.
const users = { databaseId: 'db-user', name: 'users', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }], foreignKeys: [] };
const orders = {
  databaseId: 'db-order',
  name: 'orders',
  columns: [
    { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
    { id: 'c-user_id', name: 'user_id', type: 'uuid' },
    { id: 'c-status', name: 'status', type: 'text', default: "'open'" },
    { id: 'c-created_at', name: 'created_at', type: 'timestamptz', default: 'now()' },
    { id: 'c-paid', name: 'paid', type: 'boolean', default: 'false' },
    { id: 'c-total', name: 'total', type: 'decimal', nullable: true },
    { id: 'c-day', name: 'day', type: 'date', nullable: true },
    { id: 'c-blob', name: 'blob', type: 'bytea', nullable: true },
    { id: 'c-big', name: 'big', type: 'bigint', default: '10' },
  ],
  foreignKeys: [{ columnIds: ['c-user_id'], targetTableId: 't-users', targetColumnIds: ['c-id'] }],
};
const orderItem = {
  databaseId: 'db-order',
  name: 'order_item',
  columns: [
    { id: 'c-order_id', name: 'order_id', type: 'uuid', primaryKey: true },
    { id: 'c-line', name: 'line', type: 'integer', primaryKey: true },
    { id: 'c-quantity', name: 'quantity', type: 'integer', default: '1' },
    { id: 'c-note', name: 'note', type: 'text', nullable: true },
    { id: 'c-_raw', name: '_raw', type: 'jsonb', nullable: true },
  ],
  foreignKeys: [{ columnIds: ['c-order_id'], targetTableId: 't-orders', targetColumnIds: ['c-id'], onDelete: 'Cascade' }],
};
const tables = { 't-users': users, 't-orders': orders, 't-item': orderItem };
const indexed = { ...orders, indexes: [{ name: 'orders_status_key', unique: true, columns: [{ columnId: 'c-status' }] }, { unique: false, columns: [{ columnId: 'c-user_id' }, { columnId: 'c-created_at', direction: 'desc' }] }] };
const indexed2 = { ...orders, indexes: [{ unique: false, columns: [{ columnId: 'c-status' }, { columnId: 'c-user_id' }] }] };
const node = { databaseId: 'db-order', name: 'node', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-parent_id', name: 'parent_id', type: 'uuid', nullable: true }], foreignKeys: [{ columnIds: ['c-parent_id'], targetTableId: 't-node', targetColumnIds: ['c-id'], onDelete: 'SetNull' }] };
const detail = { databaseId: 'db-order', name: 'order_detail', columns: [{ id: 'c-order_id', name: 'order_id', type: 'uuid', primaryKey: true }], foreignKeys: [{ columnIds: ['c-order_id'], targetTableId: 't-orders', targetColumnIds: ['c-id'] }] };
const kind = { name: 'Activity kind', kind: 'string', members: [{ name: 'Login', value: 'login' }, { name: 'Pat created', value: 'pat_created' }, { name: '2fa', value: '2fa' }] };
const level = { name: 'Level', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] };
const enums = { 'e-kind': kind, 'e-level': level };
const activity = (columns: object[]) => ({ databaseId: 'db-order', name: 'activity', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, ...columns], foreignKeys: [] });
const noAction = { databaseId: 'db-order', name: 'strict_ref', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-order_id', name: 'order_id', type: 'uuid', nullable: true }, { id: 'c-o2', name: 'o2', type: 'uuid' }], foreignKeys: [{ columnIds: ['c-order_id'], targetTableId: 't-orders', targetColumnIds: ['c-id'], onDelete: 'NoAction' }, { columnIds: ['c-o2'], targetTableId: 't-orders', targetColumnIds: ['c-id'], onDelete: 'Restrict' }] };
const scenarios: { name: string; tables: Record<string, unknown>; enums?: Record<string, unknown> }[] = [
  { name: 'base', tables },
  { name: 'indexed', tables: { ...tables, 't-orders': indexed } },
  { name: 'indexed2', tables: { ...tables, 't-orders': indexed2 } },
  { name: 'self+detail', tables: { 't-node': node, 't-orders': orders, 't-detail': detail, 't-users': users } },
  { name: 'actions', tables: { ...tables, 't-strict': noAction } },
  { name: 'enum-basic', tables: { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' }]) }, enums },
  { name: 'enum-default', tables: { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind', default: "'login'" }, { id: 'c-previous', name: 'previous', type: 'text', enumId: 'e-kind', nullable: true }]) }, enums },
  { name: 'enum-subset', tables: { 't-activity': activity([{ id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-kind' }, { id: 'c-main', name: 'main', type: 'text', enumId: 'e-kind', enumValues: ['login'] }]) }, enums },
  { name: 'list-cols', tables: { 't-activity': activity([{ id: 'c-tags', name: 'tags', type: 'text', listType: 'genara/postgresql/array' }, { id: 'c-ids', name: 'ids', type: 'uuid', listType: 'genara/postgresql/array', nullable: true }, { id: 'c-nums', name: 'nums', type: 'integer', listType: 'genara/postgresql/array' }]) } },
  { name: 'enum-number', tables: { 't-activity': activity([{ id: 'c-level', name: 'level', type: 'integer', enumId: 'e-level', enumValues: [2] }]) }, enums },
];

const EXPECTED: Record<string, string> = {
  "base": "-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" TEXT NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    PRIMARY KEY (\"order_id\", \"line\"),\n    CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\" (\"id\") ON DELETE CASCADE ON UPDATE CASCADE\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"user_id\" TEXT NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL,\n    \"day\" DATETIME,\n    \"blob\" BLOB,\n    \"big\" BIGINT NOT NULL DEFAULT 10\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");",
  "indexed": "-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" TEXT NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    PRIMARY KEY (\"order_id\", \"line\"),\n    CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\" (\"id\") ON DELETE CASCADE ON UPDATE CASCADE\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"user_id\" TEXT NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL,\n    \"day\" DATETIME,\n    \"blob\" BLOB,\n    \"big\" BIGINT NOT NULL DEFAULT 10\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_created_at_idx\" ON \"orders\"(\"user_id\", \"created_at\" DESC);\n\n-- CreateIndex\nCREATE UNIQUE INDEX \"orders_status_key\" ON \"orders\"(\"status\");",
  "actions": "-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" TEXT NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    PRIMARY KEY (\"order_id\", \"line\"),\n    CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\" (\"id\") ON DELETE CASCADE ON UPDATE CASCADE\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"user_id\" TEXT NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL,\n    \"day\" DATETIME,\n    \"blob\" BLOB,\n    \"big\" BIGINT NOT NULL DEFAULT 10\n);\n\n-- CreateTable\nCREATE TABLE \"strict_ref\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"order_id\" TEXT,\n    \"o2\" TEXT NOT NULL,\n    CONSTRAINT \"strict_ref_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\" (\"id\") ON DELETE NO ACTION ON UPDATE CASCADE,\n    CONSTRAINT \"strict_ref_o2_fkey\" FOREIGN KEY (\"o2\") REFERENCES \"orders\" (\"id\") ON DELETE RESTRICT ON UPDATE CASCADE\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");\n\n-- CreateIndex\nCREATE INDEX \"strict_ref_order_id_idx\" ON \"strict_ref\"(\"order_id\");\n\n-- CreateIndex\nCREATE INDEX \"strict_ref_o2_idx\" ON \"strict_ref\"(\"o2\");",
  "self+detail": "-- CreateTable\nCREATE TABLE \"node\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"parent_id\" TEXT,\n    CONSTRAINT \"node_parent_id_fkey\" FOREIGN KEY (\"parent_id\") REFERENCES \"node\" (\"id\") ON DELETE SET NULL ON UPDATE CASCADE\n);\n\n-- CreateTable\nCREATE TABLE \"order_detail\" (\n    \"order_id\" TEXT NOT NULL PRIMARY KEY,\n    CONSTRAINT \"order_detail_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\" (\"id\") ON DELETE RESTRICT ON UPDATE CASCADE\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"user_id\" TEXT NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL,\n    \"day\" DATETIME,\n    \"blob\" BLOB,\n    \"big\" BIGINT NOT NULL DEFAULT 10\n);\n\n-- CreateIndex\nCREATE INDEX \"node_parent_id_idx\" ON \"node\"(\"parent_id\");\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");",
  "enum-default": "-- CreateTable\nCREATE TABLE \"activity\" (\n    \"id\" TEXT NOT NULL PRIMARY KEY,\n    \"kind\" TEXT NOT NULL DEFAULT 'login',\n    \"previous\" TEXT\n);",
};

// Trailing blanks and runs of blank lines carry no meaning in SQL.
// An enum CHECK, which `prisma migrate diff` does not write: one clause after the column.
const CHECK_CLAUSE = / CHECK \("\w+" IN \([^)]*\)\)/g;
const normalize = (sql: string) => sql.replace(CHECK_CLAUSE, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

describe('renderMigration', () => {
  for (const name of Object.keys(EXPECTED)) {
    it(`writes the SQL Prisma writes for ${name}`, () => {
      const scenario = scenarios.find((each) => each.name === name)!;
      expect(normalize(renderMigration(['db-order'], scenario.tables as Record<string, Table>, scenario.enums as never))).toBe(EXPECTED[name]!);
    });
  }

  it('takes only the tables of its own database', () => {
    const scenario = scenarios.find((each) => each.name === 'base')!;
    expect(renderMigration(['db-user'], scenario.tables as Record<string, Table>)).toContain('CREATE TABLE "users"');
    expect(renderMigration(['db-user'], scenario.tables as Record<string, Table>)).not.toContain('"orders"');
  });

  it('leaves out a PostgreSQL uuid default, which SQLite cannot run, and keeps any other expression', () => {
    const table = {
      databaseId: 'db-order',
      name: 'audit',
      columns: [
        { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true, default: 'gen_random_uuid()' },
        { id: 'c-ref', name: 'ref', type: 'text', default: 'gen_random_uuid()' },
        { id: 'c-at', name: 'at', type: 'timestamptz', default: 'CURRENT_TIMESTAMP' },
      ],
      foreignKeys: [],
    } as unknown as Table;
    const sql = renderMigration(['db-order'], { 't-audit': table });
    expect(sql).not.toContain('gen_random_uuid');
    expect(sql).toContain('"id" TEXT NOT NULL PRIMARY KEY,');
    expect(sql).toContain('"ref" TEXT NOT NULL,');
    expect(sql).toContain('"at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP');
  });

  it('adds a CHECK per enum column, with the subset, numbers bare and quotes doubled', () => {
    const odd = { name: 'Odd', kind: 'string', members: [{ name: 'Quote', value: "it's" }, { name: 'Plain', value: 'plain' }] };
    const column = (name: string, enumId: string, extra: object = {}) => ({ name, type: enumId === 'e-level' ? 'integer' : 'text', enumId, ...extra });
    const table = activity([column('kind', 'e-kind'), column('main', 'e-kind', { enumValues: ['login'] }), column('opt', 'e-kind', { nullable: true }), column('level', 'e-level', { enumValues: [2] }), column('odd', 'e-odd')]);
    const sql = renderMigration(['db-order'], { 't-activity': table as unknown as Table }, { ...enums, 'e-odd': odd } as never);
    expect(sql).toContain(`"kind" TEXT NOT NULL CHECK ("kind" IN ('login', 'pat_created', '2fa'))`);
    expect(sql).toContain(`"main" TEXT NOT NULL CHECK ("main" IN ('login'))`);
    expect(sql).toContain(`"opt" TEXT CHECK ("opt" IN ('login', 'pat_created', '2fa'))`);
    expect(sql).toContain(`"level" INTEGER NOT NULL CHECK ("level" IN (2))`);
    expect(sql).toContain(`CHECK ("odd" IN ('it''s', 'plain'))`);

    const db = new Database(':memory:');
    db.run(sql);
    const insert = (values: { kind?: string; main?: string; opt?: string; level?: number; odd?: string }) =>
      db.run(`INSERT INTO activity (id, kind, main, opt, level, odd) VALUES ('1', ?, ?, ?, ?, ?)`, [values.kind ?? 'login', values.main ?? 'login', values.opt ?? null, values.level ?? 2, values.odd ?? "it's"]);
    expect(() => insert({})).not.toThrow();
    db.run('DELETE FROM activity');
    for (const bad of [{ kind: 'nope' }, { main: 'pat_created' }, { opt: 'nope' }, { level: 1 }, { odd: 'x' }]) expect(() => insert(bad)).toThrow(/CHECK constraint failed/);
  });
});

describe('a float8 column', () => {
  it('is written as REAL', () => {
    const table = { databaseId: 'db1', name: 'reading', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }], foreignKeys: [] };
    expect(renderMigration(['db1'], { t1: table as Table })).toContain('"ratio" REAL\n');
  });
});
