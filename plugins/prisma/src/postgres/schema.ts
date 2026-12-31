import { listColumnNames, primaryKeyOf, resolveColumnName, type Column, type ForeignKey, type Table, type TableIndex } from '@genara-io/model';
import { buildLiteralDefault } from '../default-literal.js';
import { isUpdateTime } from '../update-time.js';
import { findDefaultMember, findDefaultText, planEnums, type EnumPlan, type EnumUse, type Enums } from './enums.js';

// Same text the template wrote, so a schema edited by hand keeps its generator and datasource blocks.
const HEADER = `generator client {
  provider = "prisma-client"
  output   = "./generated/prisma"
  moduleFormat    = "cjs"
  importFileExtension = ""
}

datasource db {
  provider = "postgresql"
}
`;


type Tables = Record<string, Table>;
type Databases = Record<string, { name: string }>;

const SCALARS: Record<Column['type'], { scalar: string; native?: string }> = {
  text: { scalar: 'String' },
  uuid: { scalar: 'String', native: '@db.Uuid' },
  integer: { scalar: 'Int' },
  bigint: { scalar: 'BigInt' },
  boolean: { scalar: 'Boolean' },
  decimal: { scalar: 'Decimal' },
  // Prisma's Float is PostgreSQL's double precision by default.
  float8: { scalar: 'Float' },
  timestamptz: { scalar: 'DateTime', native: '@db.Timestamptz' },
  date: { scalar: 'DateTime', native: '@db.Date' },
  jsonb: { scalar: 'Json' },
  bytea: { scalar: 'Bytes' },
};

// Splits a snake_case table name into PascalCase words: "order_item" → "OrderItem".
export const buildModelName = (table: string): string =>
  table
    // One or more underscores: the word separator in a snake_case name.
    .split(/_+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('') || 'Table';

/** Two tables such as user_profile and UserProfile make one model, which Prisma refuses without naming the tables. */
export function refuseSharedModelNames(names: readonly string[]): void {
  const owners = new Map<string, string>();
  for (const name of names) {
    const model = buildModelName(name);
    const owner = owners.get(model);
    if (owner !== undefined && owner !== name) throw new Error(`the tables ${owner} and ${name} both become the Prisma model ${model}; rename one of them in Genara`);
    owners.set(model, name);
  }
}

// A Prisma field must start with a letter; a column starting with "_" keeps its name through @map.
const fieldName = (column: string): string => (/^[A-Za-z]/.test(column) ? column : `c${column}`);

// An integer or decimal literal, optionally negative: rendered as a Prisma literal instead of dbgenerated.
const NUMBER_LITERAL = /^-?\d+(\.\d+)?$/;

function buildDefault(column: Column, soleUuidKey: boolean): string {
  const value = column.default;
  if (value === undefined) return soleUuidKey ? ' @default(uuid())' : '';
  if (value === 'now()') return ' @default(now())';
  if (column.type === 'boolean' && (value === 'true' || value === 'false')) return ` @default(${value})`;
  if (['integer', 'bigint', 'decimal'].includes(column.type) && NUMBER_LITERAL.test(value)) return ` @default(${value})`;
  return buildLiteralDefault(column) ?? ` @default(dbgenerated(${JSON.stringify(value)}))`;
}

// One "///" line per text line: Prisma keeps these as the description of the node below; "//" lines it drops.
const buildDocLines = (text: string | undefined, indent: string): string =>
  text?.trim()
    ? text
        .trim()
        // A line break in any style.
        .split(/\r?\n/)
        .map((line) => `${indent}///${line.trim() ? ` ${line.trim()}` : ''}\n`)
        .join('')
    : '';

// A member goes in bare, an allowed text in quotes.
function pickEnumDefault(use: EnumUse, value: string): string | undefined {
  if (use.enumName !== undefined) return findDefaultMember(use, value);
  const text = findDefaultText(use, value);
  return text === undefined ? undefined : JSON.stringify(text);
}

function columnLine(column: Column, key: string[], use?: EnumUse): string {
  const { scalar: plain, native } = SCALARS[column.type];
  const scalar = use?.enumName ?? plain;
  const name = fieldName(column.name);
  const type = column.listType ? `${scalar}[]` : column.nullable ? `${scalar}?` : scalar;
  const soleKey = key.length === 1 && key[0] === column.name;
  const named = use && column.default !== undefined ? pickEnumDefault(use, column.default) : undefined;
  const attributes = [
    soleKey ? ' @id' : '',
    named === undefined ? buildDefault(column, soleKey && column.type === 'uuid') : ` @default(${named})`,
    isUpdateTime(column) ? ' @updatedAt' : '',
    native && use?.enumName === undefined ? ` ${native}` : '',
    name === column.name ? '' : ` @map(${JSON.stringify(column.name)})`,
  ].join('');
  return `${buildDocLines(column.description, '  ')}  ${name} ${type}${attributes}${use?.note === undefined ? '' : ` // ${use.note}`}\n`;
}

type Link = { owner: string; ownerTable: Table; foreignKey: ForeignKey; columns: string[]; targetColumns: string[]; targetId: string; target: Table };

const relationName = (link: Link) => `${link.ownerTable.name}_${link.columns.join('_')}_fkey`;
const isPrefix = (columns: string[], key: string[]) => columns.every((column, index) => key[index] === column);
const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((each) => b.includes(each));

/** Picks a field name not yet used on the model: the plain name, else one that names the columns. */
function claim(used: Set<string>, base: string, columns: string[]): string {
  const name = used.has(base) ? `${base}_by_${columns.join('_')}` : base;
  used.add(name);
  return name;
}

function indexLine(table: Table, index: TableIndex): string {
  const columns = index.columns.map((column) => `${fieldName(resolveColumnName(table, column.columnId))}${column.direction === 'desc' ? '(sort: Desc)' : ''}`).join(', ');
  const name = index.name === undefined ? '' : `, map: ${JSON.stringify(index.name)}`;
  return `  @@${index.unique ? 'unique' : 'index'}([${columns}]${name})\n`;
}

function modelBlock(table: Table, links: Link[], logical: Link[], databases: Databases, tableId: string, tables: Tables, plan: EnumPlan): string {
  const key = primaryKeyOf(table);
  const used = new Set(table.columns.map((column) => fieldName(column.name)));
  const lines = table.columns.map((column) => columnLine(column, key, plan.useFor(tableId, column.name)));

  for (const link of links.filter((each) => each.owner === tableId)) {
    const optional = link.columns.some((name) => table.columns.find((column) => column.name === name)?.nullable);
    const field = claim(used, link.target.name, link.columns);
    const onDelete = link.foreignKey.onDelete ? `, onDelete: ${link.foreignKey.onDelete}` : '';
    lines.push(
      `  ${field} ${buildModelName(link.target.name)}${optional ? '?' : ''} @relation(${JSON.stringify(relationName(link))}, fields: [${link.columns.map(fieldName).join(', ')}], references: [${link.targetColumns.map(fieldName).join(', ')}]${onDelete})\n`,
    );
  }
  for (const link of links.filter((each) => each.targetId === tableId)) {
    const ownerKey = primaryKeyOf(link.ownerTable);
    const single = sameSet(link.columns, ownerKey);
    const field = claim(used, link.ownerTable.name, link.columns);
    lines.push(`  ${field} ${buildModelName(link.ownerTable.name)}${single ? '?' : '[]'} @relation(${JSON.stringify(relationName(link))})\n`);
  }
  for (const link of logical.filter((each) => each.owner === tableId)) {
    const database = databases[link.target.databaseId]?.name ?? 'another database';
    lines.push(
      `  // logical reference to ${database}.${link.target.name}(${link.targetColumns.join(', ')}): not enforced by the database\n`,
    );
  }

  const blockLines: string[] = [];
  if (key.length > 1) blockLines.push(`  @@id([${key.map(fieldName).join(', ')}])\n`);
  const indexes = table.indexes ?? [];
  for (const link of [...links, ...logical].filter((each) => each.owner === tableId)) {
    // An explicit index that starts with the foreign-key columns serves the lookup already.
    const covered = indexes.some((index) => isPrefix(link.columns, index.columns.map((column) => resolveColumnName(table, column.columnId))));
    if (!isPrefix(link.columns, key) && !covered) blockLines.push(`  @@index([${link.columns.map(fieldName).join(', ')}])\n`);
  }
  for (const index of indexes) blockLines.push(indexLine(table, index));
  blockLines.push(`  @@map(${JSON.stringify(table.name)})\n`);
  return `${buildDocLines(tables[tableId]!.description, '')}model ${buildModelName(tables[tableId]!.name)} {\n${lines.join('')}\n${blockLines.join('')}}\n\n`;
}

/** The tables of the given databases with their ids, sorted by name: the order models and enum names are picked in. */
export const listOwnTables = (databaseIds: string | readonly string[], tables: Tables): [string, Table][] => {
  const members = new Set(typeof databaseIds === 'string' ? [databaseIds] : databaseIds);
  return Object.entries(tables)
    .filter(([, table]) => members.has(table.databaseId))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
};

/** The enums of one database (or group) as Prisma names them: genara/postgresql creates each enum type under that name. */
export function planDatabaseEnums(databaseIds: string | readonly string[], tables: Tables, enums: Enums = {}): EnumPlan {
  const own = listOwnTables(databaseIds, tables);
  // Prisma keeps models and enums in one namespace.
  return planEnums(own, enums, new Set(own.map(([, table]) => buildModelName(table.name))));
}

/**
 * All tables of one PostgreSQL database (the spec databases of a group) as a Prisma schema. Foreign keys inside it are
 * real relations; a key into another database stays a plain column. Without a database only the generator and datasource remain.
 */
export function renderSchema(databaseIds: readonly string[], tables: Tables, databases: Databases, enums: Enums = {}): string {
  if (databaseIds.length === 0) return HEADER;
  const members = new Set(databaseIds);
  const own = listOwnTables(databaseIds, tables);
  refuseSharedModelNames(own.map(([, table]) => table.name));

  const links: Link[] = [];
  const logical: Link[] = [];
  for (const [owner, ownerTable] of own) {
    for (const foreignKey of ownerTable.foreignKeys) {
      const target = tables[foreignKey.targetTableId];
      if (!target) continue;
      const columns = listColumnNames(ownerTable, foreignKey.columnIds);
      const targetColumns = listColumnNames(target, foreignKey.targetColumnIds);
      (members.has(target.databaseId) ? links : logical).push({ owner, ownerTable, foreignKey, columns, targetColumns, targetId: foreignKey.targetTableId, target });
    }
  }

  const plan = planDatabaseEnums(databaseIds, tables, enums);
  return HEADER + plan.blocks + own.map(([id, table]) => modelBlock(table, links, logical, databases, id, tables, plan)).join('');
}
