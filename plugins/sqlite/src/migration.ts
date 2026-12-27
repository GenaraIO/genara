import { primaryKeyOf, resolveColumnName, type Column, type Table, type TableIndex } from '@genara-io/model';
import { findDefaultMember, type EnumUse, type Enums } from './enums.js';
import { buildRelationName, isPrefixOf, planGroup, type Link } from './plan.js';

type Tables = Record<string, Table>;

// The SQL type Prisma writes for each scalar on SQLite.
const SQL_TYPES: Record<Column['type'], string> = {
  text: 'TEXT',
  uuid: 'TEXT',
  integer: 'INTEGER',
  bigint: 'BIGINT',
  boolean: 'BOOLEAN',
  decimal: 'DECIMAL',
  float8: 'REAL',
  timestamptz: 'DATETIME',
  date: 'DATETIME',
  jsonb: 'JSONB',
  bytea: 'BLOB',
};

const quote = (name: string): string => `"${name}"`;
const quoteList = (names: string[]): string => names.map(quote).join(', ');

// One pair of single quotes around the text, as SQL writes a string default.
const QUOTED_TEXT = /^'(.*)'$/;
// A PostgreSQL uuid generator, with or without a schema prefix: the Prisma client fills the id in, SQLite has no such function.
const POSTGRES_UUID_DEFAULT = /^(?:\w+\.)?(?:gen_random_uuid|uuid_generate_v4)\(\)$/i;

function buildDefault(column: Column, use: EnumUse | undefined): string {
  const value = column.default;
  if (value === undefined) return '';
  if (use?.enumName !== undefined && findDefaultMember(use, value) !== undefined) return ` DEFAULT '${(QUOTED_TEXT.exec(value)?.[1] ?? value).replaceAll("'", "''")}'`;
  if (value === 'now()') return ' DEFAULT CURRENT_TIMESTAMP';
  if ((column.type === 'uuid' || column.type === 'text') && POSTGRES_UUID_DEFAULT.test(value)) return '';
  return ` DEFAULT ${value}`;
}

// A SQL literal: numbers bare, text in single quotes with each quote doubled.
const buildLiteral = (value: string | number): string => (typeof value === 'number' ? String(value) : `'${value.replaceAll("'", "''")}'`);

// Prisma writes no CHECK for an enum column; a NULL passes a CHECK, so optional columns stay optional.
const buildCheck = (column: Column, use: EnumUse | undefined): string =>
  use === undefined || use.allowed.length === 0 ? '' : ` CHECK (${quote(column.name)} IN (${use.allowed.map(buildLiteral).join(', ')}))`;

const ACTIONS = { Cascade: 'CASCADE', Restrict: 'RESTRICT', NoAction: 'NO ACTION', SetNull: 'SET NULL' } as const;

function buildForeignKey(link: Link): string {
  const optional = link.columns.some((name) => link.ownerTable.columns.find((column) => column.name === name)?.nullable);
  // Prisma's own default: a required relation restricts, an optional one clears.
  const onDelete = ACTIONS[link.foreignKey.onDelete ?? (optional ? 'SetNull' : 'Restrict')];
  return `    CONSTRAINT ${quote(buildRelationName(link))} FOREIGN KEY (${quoteList(link.columns)}) REFERENCES ${quote(link.target.name)} (${quoteList(link.targetColumns)}) ON DELETE ${onDelete} ON UPDATE CASCADE`;
}

function buildTable(table: Table, links: Link[], tableId: string, enums: { useFor: (tableId: string, column: string) => EnumUse | undefined }, name = table.name): string {
  const key = primaryKeyOf(table);
  const lines = table.columns.map((column) => {
    const soleKey = key.length === 1 && key[0] === column.name;
    const use = enums.useFor(tableId, column.name);
    const type = use?.enumName !== undefined ? 'TEXT' : SQL_TYPES[column.type];
    return `    ${quote(column.name)} ${type}${column.nullable ? '' : ' NOT NULL'}${soleKey ? ' PRIMARY KEY' : ''}${buildDefault(column, use)}${buildCheck(column, use)}`;
  });
  const constraints = links.filter((each) => each.owner === tableId).map(buildForeignKey);
  // Prisma sets a composite key apart from the columns with a blank line.
  if (key.length > 1) constraints.unshift(`    PRIMARY KEY (${quoteList(key)})`);
  const body = constraints.length > 0 && key.length > 1 ? `${lines.join(',\n')},\n\n${constraints.join(',\n')}` : [...lines, ...constraints].join(',\n');
  return `-- CreateTable\nCREATE TABLE ${quote(name)} (\n${body}\n);\n`;
}

const buildIndexName = (table: Table, columns: string[], unique: boolean): string => `${table.name}_${columns.join('_')}_${unique ? 'key' : 'idx'}`;

// An index with its columns resolved to names; the foreign-key indexes made here have no ids to carry.
type IndexSpec = { name?: string; unique: boolean; columns: { name: string; direction?: 'asc' | 'desc' }[] };

const resolveIndex = (table: Table, index: TableIndex): IndexSpec => ({
  ...(index.name === undefined ? {} : { name: index.name }),
  unique: index.unique,
  columns: index.columns.map((column) => ({ name: resolveColumnName(table, column.columnId), ...(column.direction === undefined ? {} : { direction: column.direction }) })),
});

export type PlannedIndex = { name: string; sql: string };

function buildIndex(table: Table, index: IndexSpec): PlannedIndex {
  const columns = index.columns.map((column) => `${quote(column.name)}${column.direction === 'desc' ? ' DESC' : ''}`).join(', ');
  const name = index.name ?? buildIndexName(table, index.columns.map((column) => column.name), index.unique);
  return { name, sql: `-- CreateIndex\nCREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${quote(name)} ON ${quote(table.name)}(${columns});\n` };
}

type Planned = ReturnType<typeof planGroup>;

function buildTableIndexes(id: string, table: Table, planned: Planned): PlannedIndex[] {
  const { links, logical } = planned;
  const key = primaryKeyOf(table);
  const explicit = (table.indexes ?? []).map((index) => resolveIndex(table, index));
  // A foreign key without a covering index or primary key gets one, as the schema writes it.
  const implicit = [...links, ...logical]
    .filter((link) => link.owner === id)
    .filter((link) => !isPrefixOf(link.columns, key) && !explicit.some((index) => isPrefixOf(link.columns, index.columns.map((column) => column.name))))
    .map((link): IndexSpec => ({ unique: false, columns: link.columns.map((name) => ({ name })) }));
  // Prisma writes the plain indexes first and the unique ones after them.
  const ordered = [...implicit, ...explicit];
  return [...ordered.filter((index) => !index.unique), ...ordered.filter((index) => index.unique)].map((index) => buildIndex(table, index));
}

/** The first migration of a group of databases: one CREATE TABLE per table of every member, the indexes after them. Same text as what `prisma migrate diff --from-empty --script` writes for the schema, so a Prisma client reads it as its own. */
export function renderMigration(databaseIds: readonly string[], tables: Tables, enums: Enums = {}): string {
  const planned = planGroup(databaseIds, tables, enums);
  const blocks = planned.own.map(([id, table]) => buildTable(table, planned.links, id, planned.plan));
  const indexes = planned.own.flatMap(([id, table]) => buildTableIndexes(id, table, planned).map((index) => index.sql));
  return [...blocks, ...indexes].join('\n');
}

/** One table of a database as the migration writes it: its CREATE TABLE text, its columns by id and its indexes. */
export type PlannedTable = {
  name: string;
  columns: { id: string; name: string }[];
  /** The CREATE TABLE statement under another name, for a rebuild. */
  buildCreate: (name: string) => string;
  create: string;
  indexes: PlannedIndex[];
};

/** Every table of a group by table id, as the first migration would write it. */
export function planTables(databaseIds: readonly string[], tables: Tables, enums: Enums = {}): Map<string, PlannedTable> {
  const planned = planGroup(databaseIds, tables, enums);
  return new Map(
    planned.own.map(([id, table]) => [
      id,
      {
        name: table.name,
        columns: table.columns.map((column) => ({ id: column.id, name: column.name })),
        buildCreate: (name: string) => buildTable(table, planned.links, id, planned.plan, name),
        create: buildTable(table, planned.links, id, planned.plan),
        indexes: buildTableIndexes(id, table, planned),
      },
    ]),
  );
}
