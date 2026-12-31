import { describe, expect, it } from 'bun:test';
import type { Table } from '@genara-io/model';
import { renderMigration } from '../src/migration';
import { keepEnumTypes } from '../src/enums';

// Each fixture is a schema the tests of renderSchema also use; the expected text is what
// `prisma migrate diff --from-empty --to-schema --script` (Prisma 7.10.1, PostgreSQL) wrote for it.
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
const kind = { name: 'Activity kind', kind: 'string', members: [{ name: 'Login', value: 'login' }, { name: 'Pat created', value: 'pat_created' }, { name: '2fa', value: 'mfa' }] };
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
  "base": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" UUID NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    CONSTRAINT \"order_item_pkey\" PRIMARY KEY (\"order_id\",\"line\")\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" UUID NOT NULL,\n    \"user_id\" UUID NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL(65,30),\n    \"day\" DATE,\n    \"blob\" BYTEA,\n    \"big\" BIGINT NOT NULL DEFAULT 10,\n\n    CONSTRAINT \"orders_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");\n\n-- AddForeignKey\nALTER TABLE \"order_item\" ADD CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;",
  "indexed": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" UUID NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    CONSTRAINT \"order_item_pkey\" PRIMARY KEY (\"order_id\",\"line\")\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" UUID NOT NULL,\n    \"user_id\" UUID NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL(65,30),\n    \"day\" DATE,\n    \"blob\" BYTEA,\n    \"big\" BIGINT NOT NULL DEFAULT 10,\n\n    CONSTRAINT \"orders_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_created_at_idx\" ON \"orders\"(\"user_id\", \"created_at\" DESC);\n\n-- CreateIndex\nCREATE UNIQUE INDEX \"orders_status_key\" ON \"orders\"(\"status\");\n\n-- AddForeignKey\nALTER TABLE \"order_item\" ADD CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;",
  "actions": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateTable\nCREATE TABLE \"order_item\" (\n    \"order_id\" UUID NOT NULL,\n    \"line\" INTEGER NOT NULL,\n    \"quantity\" INTEGER NOT NULL DEFAULT 1,\n    \"note\" TEXT,\n    \"_raw\" JSONB,\n\n    CONSTRAINT \"order_item_pkey\" PRIMARY KEY (\"order_id\",\"line\")\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" UUID NOT NULL,\n    \"user_id\" UUID NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL(65,30),\n    \"day\" DATE,\n    \"blob\" BYTEA,\n    \"big\" BIGINT NOT NULL DEFAULT 10,\n\n    CONSTRAINT \"orders_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateTable\nCREATE TABLE \"strict_ref\" (\n    \"id\" UUID NOT NULL,\n    \"order_id\" UUID,\n    \"o2\" UUID NOT NULL,\n\n    CONSTRAINT \"strict_ref_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");\n\n-- CreateIndex\nCREATE INDEX \"strict_ref_order_id_idx\" ON \"strict_ref\"(\"order_id\");\n\n-- CreateIndex\nCREATE INDEX \"strict_ref_o2_idx\" ON \"strict_ref\"(\"o2\");\n\n-- AddForeignKey\nALTER TABLE \"order_item\" ADD CONSTRAINT \"order_item_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE CASCADE ON UPDATE CASCADE;\n\n-- AddForeignKey\nALTER TABLE \"strict_ref\" ADD CONSTRAINT \"strict_ref_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE NO ACTION ON UPDATE CASCADE;\n\n-- AddForeignKey\nALTER TABLE \"strict_ref\" ADD CONSTRAINT \"strict_ref_o2_fkey\" FOREIGN KEY (\"o2\") REFERENCES \"orders\"(\"id\") ON DELETE RESTRICT ON UPDATE CASCADE;",
  "self+detail": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateTable\nCREATE TABLE \"node\" (\n    \"id\" UUID NOT NULL,\n    \"parent_id\" UUID,\n\n    CONSTRAINT \"node_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateTable\nCREATE TABLE \"order_detail\" (\n    \"order_id\" UUID NOT NULL,\n\n    CONSTRAINT \"order_detail_pkey\" PRIMARY KEY (\"order_id\")\n);\n\n-- CreateTable\nCREATE TABLE \"orders\" (\n    \"id\" UUID NOT NULL,\n    \"user_id\" UUID NOT NULL,\n    \"status\" TEXT NOT NULL DEFAULT 'open',\n    \"created_at\" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,\n    \"paid\" BOOLEAN NOT NULL DEFAULT false,\n    \"total\" DECIMAL(65,30),\n    \"day\" DATE,\n    \"blob\" BYTEA,\n    \"big\" BIGINT NOT NULL DEFAULT 10,\n\n    CONSTRAINT \"orders_pkey\" PRIMARY KEY (\"id\")\n);\n\n-- CreateIndex\nCREATE INDEX \"node_parent_id_idx\" ON \"node\"(\"parent_id\");\n\n-- CreateIndex\nCREATE INDEX \"orders_user_id_idx\" ON \"orders\"(\"user_id\");\n\n-- AddForeignKey\nALTER TABLE \"node\" ADD CONSTRAINT \"node_parent_id_fkey\" FOREIGN KEY (\"parent_id\") REFERENCES \"node\"(\"id\") ON DELETE SET NULL ON UPDATE CASCADE;\n\n-- AddForeignKey\nALTER TABLE \"order_detail\" ADD CONSTRAINT \"order_detail_order_id_fkey\" FOREIGN KEY (\"order_id\") REFERENCES \"orders\"(\"id\") ON DELETE RESTRICT ON UPDATE CASCADE;",
  "enum-subset": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateEnum\nCREATE TYPE \"ActivityKind\" AS ENUM ('login', 'pat_created', 'mfa');\n\n-- CreateEnum\nCREATE TYPE \"ActivityMain\" AS ENUM ('login');\n\n-- CreateTable\nCREATE TABLE \"activity\" (\n    \"id\" UUID NOT NULL,\n    \"kind\" \"ActivityKind\" NOT NULL,\n    \"main\" \"ActivityMain\" NOT NULL,\n\n    CONSTRAINT \"activity_pkey\" PRIMARY KEY (\"id\")\n);",
  "list-cols": "-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS \"public\";\n\n-- CreateTable\nCREATE TABLE \"activity\" (\n    \"id\" UUID NOT NULL,\n    \"tags\" TEXT[],\n    \"ids\" UUID[],\n    \"nums\" INTEGER[],\n\n    CONSTRAINT \"activity_pkey\" PRIMARY KEY (\"id\")\n);",
};

// Trailing blanks and runs of blank lines carry no meaning in SQL.
const normalize = (sql: string) => sql.replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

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

  it('escapes a quote in an enum value and a text default, which Prisma 7.10.1 leaves bare', () => {
    const table = {
      databaseId: 'db-order',
      name: 'activity',
      columns: [
        { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true },
        { id: 'c-kind', name: 'kind', type: 'text', enumId: 'e-odd', default: "'it''s'" },
      ],
      foreignKeys: [],
    } as unknown as Table;
    const enums = { 'e-odd': { name: 'Odd', kind: 'string', members: [{ name: 'Quote', value: "it's" }] } };
    const sql = renderMigration(['db-order'], { 't-activity': table }, enums as never);
    expect(sql).toContain(`"kind" TEXT NOT NULL DEFAULT 'it''s'`);
    expect(sql).toContain(`CONSTRAINT "activity_kind_check" CHECK ("kind" IN ('it''s')),`);
    expect(renderMigration(['db-order'], { 't-activity': table }, keepEnumTypes(enums as never))).toContain(`CREATE TYPE "Odd" AS ENUM ('it''s');`);
  });
});

describe('a float8 column', () => {
  it('is written as DOUBLE PRECISION', () => {
    const table = { databaseId: 'db1', name: 'reading', columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }], foreignKeys: [] };
    expect(renderMigration(['db1'], { t1: table as Table })).toContain('"ratio" DOUBLE PRECISION,');
  });
});

describe('a described table and column', () => {
  const table = {
    databaseId: 'db1',
    name: 'reading',
    description: "Sensor's values",
    columns: [{ id: 'c-id', name: 'id', type: 'uuid', primaryKey: true, description: 'Row key' }, { id: 'c-ratio', name: 'ratio', type: 'float8', nullable: true }],
    foreignKeys: [],
  } as Table;

  it('gets COMMENT ON for the table and the described column, quotes escaped, none for the rest', () => {
    const sql = renderMigration(['db1'], { t1: table });
    expect(sql).toContain(`-- CreateComment\nCOMMENT ON TABLE "reading" IS 'Sensor''s values';\nCOMMENT ON COLUMN "reading"."id" IS 'Row key';\n`);
    expect(sql).not.toContain('"ratio" IS');
  });

  it('writes no comment block for a table without descriptions', () => {
    expect(renderMigration(['db1'], { t1: { ...table, description: undefined, columns: [table.columns[1]!, { id: 'c-id', name: 'id', type: 'uuid', primaryKey: true }] } as Table })).not.toContain('CreateComment');
  });
});

describe('a group of databases', () => {
  it('keeps a foreign key between two databases of one group as a real one', () => {
    const sql = renderMigration(['db-order', 'db-user'], tables as Record<string, Table>);
    expect(sql).toContain('CREATE TABLE "users"');
    expect(sql).toContain('ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id")');
  });

  it('keeps it a plain indexed column when the other database is elsewhere', () => {
    const sql = renderMigration(['db-order'], tables as Record<string, Table>);
    expect(sql).not.toContain('REFERENCES "users"');
    expect(sql).toContain('CREATE INDEX "orders_user_id_idx"');
  });
});

describe('a number enum column', () => {
  it('stays INTEGER and gets a named CHECK with its values; an empty subset gets none', () => {
    const sql = renderMigration(['db-order'], scenarios.find((each) => each.name === 'enum-number')!.tables as Record<string, Table>, enums as never);
    expect(sql).toContain('"level" INTEGER NOT NULL,');
    expect(sql).toContain('CONSTRAINT "activity_level_check" CHECK ("level" IN (2)),');
    const none = activity([{ id: 'c-level', name: 'level', type: 'integer', enumId: 'e-level', enumValues: [] }]);
    expect(renderMigration(['db-order'], { 't-activity': none } as unknown as Record<string, Table>, enums as never)).not.toContain('CHECK');
  });

  it('checks every entry of a list', () => {
    const list = activity([{ id: 'c-levels', name: 'levels', type: 'integer', enumId: 'e-level', listType: 'genara/postgresql/array' }]);
    expect(renderMigration(['db-order'], { 't-activity': list } as unknown as Record<string, Table>, enums as never)).toContain('CHECK ("levels" <@ ARRAY[1, 2]::INTEGER[])');
  });

  it('writes no CHECK for a string enum, which has its own type', () => {
    const sql = renderMigration(['db-order'], scenarios.find((each) => each.name === 'enum-default')!.tables as Record<string, Table>, enums as never);
    expect(sql).toContain(`"kind" "ActivityKind" NOT NULL DEFAULT 'login'`);
    expect(sql).not.toContain('CHECK');
  });
});
