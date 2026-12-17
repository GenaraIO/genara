import { primaryKeyOf, resolveColumnName, type Column, type Table, type TableIndex } from '@genara-io/model';
import { findDefaultMember, type EnumColumn, type EnumUse, type Enums, type EnumValue } from './enums.js';
import { buildRelationName, isPrefixOf, planGroup, type Link } from './schema.js';

type Tables = Record<string, Table>;

// The SQL type Prisma writes for each scalar on PostgreSQL, with the native types the schema asks for.
const SQL_TYPES: Record<Column['type'], string> = {
  text: 'TEXT',
  uuid: 'UUID',
  integer: 'INTEGER',
  bigint: 'BIGINT',
  boolean: 'BOOLEAN',
  decimal: 'DECIMAL(65,30)',
  float8: 'DOUBLE PRECISION',
  timestamptz: 'TIMESTAMPTZ',
  date: 'DATE',
  jsonb: 'JSONB',
  bytea: 'BYTEA',
};

export const quote = (name: string): string => `"${name}"`;
export const quoteList = (names: string[], separator = ', '): string => names.map(quote).join(separator);
export const quoteText = (text: string): string => `'${text.replaceAll("'", "''")}'`;

// One pair of single quotes around the text, as SQL writes a string default.
const QUOTED_TEXT = /^'(.*)'$/;

function buildDefault(column: Column, use: EnumUse | undefined): string | undefined {
  const value = column.default;
  if (value === undefined) return undefined;
  if (use?.enumName !== undefined && findDefaultMember(use, value) !== undefined) return quoteText(QUOTED_TEXT.exec(value)?.[1] ?? value);
  return value === 'now()' ? 'CURRENT_TIMESTAMP' : value;
}

// A SQL literal: numbers bare, text in single quotes with each quote doubled.
const buildLiteral = (value: EnumValue): string => (typeof value === 'number' ? String(value) : quoteText(value));

/** The values a number-enum column allows: PostgreSQL has no enum type over numbers, so a CHECK lists them. */
function listNumberValues(column: EnumColumn, enums: Enums): EnumValue[] | undefined {
  const definition = column.enumId === undefined ? undefined : enums[column.enumId];
  if (definition?.kind !== 'number') return undefined;
  const members = column.enumValues === undefined ? definition.members : definition.members.filter((member) => column.enumValues!.includes(member.value));
  return members.length === 0 ? undefined : members.map((member) => member.value);
}

const ACTIONS = { Cascade: 'CASCADE', Restrict: 'RESTRICT', NoAction: 'NO ACTION', SetNull: 'SET NULL' } as const;

export type PlannedColumn = { id: string; name: string; type: string; enumName?: string; notNull: boolean; default?: string; comment?: string };
export type PlannedConstraint = { name: string; sql: string };
export type PlannedForeignKey = PlannedConstraint & { targetId: string };

/** One table as the migrations write it: columns by id, key by column ids, CHECKs, indexes, foreign keys it owns, its CREATE TABLE text. */
export type PlannedTable = {
  name: string;
  columns: PlannedColumn[];
  keyIds: string[];
  keyNames: string[];
  checks: PlannedConstraint[];
  indexes: PlannedConstraint[];
  foreignKeys: PlannedForeignKey[];
  comment?: string;
  create: string;
};

export type PlannedSchema = { tables: Map<string, PlannedTable>; enumTypes: Map<string, string[]> };

export const buildColumnDefinition = (column: PlannedColumn): string =>
  `${quote(column.name)} ${column.type}${column.notNull ? ' NOT NULL' : ''}${column.default === undefined ? '' : ` DEFAULT ${column.default}`}`;

function buildForeignKey(link: Link): PlannedForeignKey {
  const optional = link.columns.some((name) => link.ownerTable.columns.find((column) => column.name === name)?.nullable);
  // Prisma's own default: a required relation restricts, an optional one clears.
  const onDelete = ACTIONS[link.foreignKey.onDelete ?? (optional ? 'SetNull' : 'Restrict')];
  const name = buildRelationName(link);
  return {
    name,
    targetId: link.targetId,
    sql: `-- AddForeignKey\nALTER TABLE ${quote(link.ownerTable.name)} ADD CONSTRAINT ${quote(name)} FOREIGN KEY (${quoteList(link.columns)}) REFERENCES ${quote(link.target.name)}(${quoteList(link.targetColumns)}) ON DELETE ${onDelete} ON UPDATE CASCADE;\n`,
  };
}

const buildIndexName = (table: Table, columns: string[], unique: boolean): string => `${table.name}_${columns.join('_')}_${unique ? 'key' : 'idx'}`;

// An index with its columns resolved to names; the foreign-key indexes made here have no ids to carry.
type IndexSpec = { name?: string; unique: boolean; columns: { name: string; direction?: 'asc' | 'desc' }[] };

const resolveIndex = (table: Table, index: TableIndex): IndexSpec => ({
  ...(index.name === undefined ? {} : { name: index.name }),
  unique: index.unique,
  columns: index.columns.map((column) => ({ name: resolveColumnName(table, column.columnId), ...(column.direction === undefined ? {} : { direction: column.direction }) })),
});

function buildIndex(table: Table, index: IndexSpec): PlannedConstraint {
  const columns = index.columns.map((column) => `${quote(column.name)}${column.direction === 'desc' ? ' DESC' : ''}`).join(', ');
  const name = index.name ?? buildIndexName(table, index.columns.map((column) => column.name), index.unique);
  return { name, sql: `-- CreateIndex\nCREATE ${index.unique ? 'UNIQUE ' : ''}INDEX ${quote(name)} ON ${quote(table.name)}(${columns});\n` };
}

function planColumns(table: Table, tableId: string, useFor: (tableId: string, column: string) => EnumUse | undefined): PlannedColumn[] {
  return table.columns.map((column) => {
    const use = useFor(tableId, column.name);
    const base = use?.enumName === undefined ? SQL_TYPES[column.type] : quote(use.enumName);
    const fallback = buildDefault(column, use);
    const comment = column.description?.trim();
    return {
      id: column.id,
      name: column.name,
      type: `${base}${column.listType ? '[]' : ''}`,
      ...(use?.enumName === undefined ? {} : { enumName: use.enumName }),
      // A list column has no NOT NULL: Prisma cannot make a scalar list required.
      notNull: !column.nullable && !column.listType,
      ...(fallback === undefined ? {} : { default: fallback }),
      ...(comment ? { comment } : {}),
    };
  });
}

function buildCreate(table: Table, columns: PlannedColumn[], checks: PlannedConstraint[], keyNames: string[]): string {
  const lines = columns.map((column) => `    ${buildColumnDefinition(column)}`);
  const constraints = [...checks.map((check) => `    CONSTRAINT ${quote(check.name)} ${check.sql}`), `    CONSTRAINT ${quote(`${table.name}_pkey`)} PRIMARY KEY (${quoteList(keyNames, ',')})`];
  return `-- CreateTable\nCREATE TABLE ${quote(table.name)} (\n${lines.join(',\n')},\n\n${constraints.join(',\n')}\n);\n`;
}

/** Every table of a group and every enum type its tables use, as the migrations write them. */
export function planSchema(databaseIds: readonly string[], tables: Tables, enums: Enums = {}): PlannedSchema {
  const planned = planGroup(databaseIds, tables, enums);
  const { own, links, logical, plan } = planned;
  const enumTypes = new Map<string, string[]>();
  const result = new Map<string, PlannedTable>();
  for (const [id, table] of own) {
    const columns = planColumns(table, id, plan.useFor);
    for (const column of table.columns) {
      const use = plan.useFor(id, column.name);
      if (use?.enumName !== undefined && !enumTypes.has(use.enumName)) enumTypes.set(use.enumName, [...use.members.keys()].map(String));
    }
    const checks = (table.columns as EnumColumn[]).flatMap((column) => {
      const values = listNumberValues(column, enums);
      // A NULL passes a CHECK, so an optional column stays optional.
      return values === undefined ? [] : [{ name: `${table.name}_${column.name}_check`, sql: `CHECK (${quote(column.name)} IN (${values.map(buildLiteral).join(', ')}))` }];
    });
    const keyNames = primaryKeyOf(table);
    const explicit = (table.indexes ?? []).map((index) => resolveIndex(table, index));
    // A foreign key without a covering index or primary key gets one, as the Prisma schema writes it.
    const implicit = [...links, ...logical]
      .filter((link) => link.owner === id)
      .filter((link) => !isPrefixOf(link.columns, keyNames) && !explicit.some((index) => isPrefixOf(link.columns, index.columns.map((column) => column.name))))
      .map((link): IndexSpec => ({ unique: false, columns: link.columns.map((name) => ({ name })) }));
    // Prisma writes the plain indexes first and the unique ones after them.
    const ordered = [...implicit, ...explicit];
    const comment = table.description?.trim();
    result.set(id, {
      name: table.name,
      columns,
      keyIds: keyNames.map((name) => table.columns.find((column) => column.name === name)?.id ?? name),
      keyNames,
      checks,
      indexes: [...ordered.filter((index) => !index.unique), ...ordered.filter((index) => index.unique)].map((index) => buildIndex(table, index)),
      foreignKeys: links.filter((link) => link.owner === id).map(buildForeignKey),
      ...(comment ? { comment } : {}),
      create: buildCreate(table, columns, checks, keyNames),
    });
  }
  return { tables: result, enumTypes: new Map([...enumTypes].sort(([left], [right]) => left.localeCompare(right))) };
}

export const buildCreateEnum = (name: string, values: string[]): string => `-- CreateEnum\nCREATE TYPE ${quote(name)} AS ENUM (${values.map(quoteText).join(', ')});\n`;

/** COMMENT ON for a described table and its described columns; nothing otherwise. */
function buildComments(table: PlannedTable): string {
  const statements = [
    ...(table.comment === undefined ? [] : [`COMMENT ON TABLE ${quote(table.name)} IS ${quoteText(table.comment)};`]),
    ...table.columns.filter((column) => column.comment !== undefined).map((column) => `COMMENT ON COLUMN ${quote(table.name)}.${quote(column.name)} IS ${quoteText(column.comment!)};`),
  ];
  return statements.length === 0 ? '' : `-- CreateComment\n${statements.join('\n')}\n`;
}

/** The first migration of a group: the text `prisma migrate diff --from-empty --script` writes for its schema, plus a CHECK per number-enum column. */
export function renderMigration(databaseIds: readonly string[], tables: Tables, enums: Enums = {}): string {
  const { tables: planned, enumTypes } = planSchema(databaseIds, tables, enums);
  const all = [...planned.values()];
  return [
    '-- CreateSchema\nCREATE SCHEMA IF NOT EXISTS "public";\n',
    ...[...enumTypes].map(([name, values]) => buildCreateEnum(name, values)),
    ...all.map((table) => table.create),
    ...all.map(buildComments).filter(Boolean),
    ...all.flatMap((table) => table.indexes.map((index) => index.sql)),
    ...all.flatMap((table) => table.foreignKeys.map((foreignKey) => foreignKey.sql)),
  ].join('\n');
}
