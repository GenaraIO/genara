import { primaryKeyOf, resolveColumnName, type Column, type Table, type TableIndex } from '@genara-io/model';
import { buildLiteralDefault } from '../default-literal.js';
import { isUpdateTime } from '../update-time.js';
import { findDefaultMember, findDefaultText, type EnumPlan, type EnumUse, type Enums } from './enums.js';
import { buildModelName, buildRelationName, isPrefixOf, planGroup, type Link } from './plan.js';

// Same text the template wrote, so a schema edited by hand keeps its generator and datasource blocks.
const HEADER = `generator client {
  provider = "prisma-client"
  output   = "./generated/prisma"
  moduleFormat    = "cjs"
  importFileExtension = ""
}

datasource db {
  provider = "sqlite"
}
`;


type Tables = Record<string, Table>;
type Databases = Record<string, { name: string }>;

// SQLite has no native-type attributes: every column is the plain Prisma scalar.
const SCALARS: Record<Column['type'], string> = {
  text: 'String',
  uuid: 'String',
  integer: 'Int',
  bigint: 'BigInt',
  boolean: 'Boolean',
  decimal: 'Decimal',
  float8: 'Float',
  timestamptz: 'DateTime',
  date: 'DateTime',
  jsonb: 'Json',
  bytea: 'Bytes',
};

// A Prisma field must start with a letter; a column starting with "_" keeps its name through @map.
// The regex accepts a name that starts with a letter and rejects one starting with "_" or a digit.
const buildFieldName = (column: string): string => (/^[A-Za-z]/.test(column) ? column : `c${column}`);

// An integer or decimal literal, optionally negative: rendered as a Prisma literal instead of dbgenerated.
const NUMBER_LITERAL = /^-?\d+(\.\d+)?$/;

// PostgreSQL's uuid generators, with or without a schema prefix: SQLite has neither, Prisma's uuid() does the same job.
const POSTGRES_UUID_DEFAULT = /^(?:\w+\.)?(?:gen_random_uuid|uuid_generate_v4)\(\)$/i;

function buildDefault(column: Column, soleUuidKey: boolean): string {
  const value = column.default;
  if (value === undefined) return soleUuidKey ? ' @default(uuid())' : '';
  if ((column.type === 'uuid' || column.type === 'text') && POSTGRES_UUID_DEFAULT.test(value)) return ' @default(uuid())';
  if (value === 'now()') return ' @default(now())';
  if (column.type === 'boolean' && (value === 'true' || value === 'false')) return ` @default(${value})`;
  if (['integer', 'bigint', 'decimal'].includes(column.type) && NUMBER_LITERAL.test(value)) return ` @default(${value})`;
  // Prisma writes the default of a Json column into SQLite without quotes, which SQLite refuses.
  const literal = column.type === 'text' && !column.listType ? buildLiteralDefault(column) : undefined;
  return literal ?? ` @default(dbgenerated(${JSON.stringify(value)}))`;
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

function renderColumnLine(column: Column, key: string[], use?: EnumUse): string {
  const scalar = use?.enumName ?? SCALARS[column.type];
  const name = buildFieldName(column.name);
  const type = column.nullable ? `${scalar}?` : scalar;
  const soleKey = key.length === 1 && key[0] === column.name;
  const named = use && column.default !== undefined ? pickEnumDefault(use, column.default) : undefined;
  const attributes = [
    soleKey ? ' @id' : '',
    named === undefined ? buildDefault(column, soleKey && column.type === 'uuid') : ` @default(${named})`,
    isUpdateTime(column) ? ' @updatedAt' : '',
    name === column.name ? '' : ` @map(${JSON.stringify(column.name)})`,
  ].join('');
  return `${buildDocLines(column.description, '  ')}  ${name} ${type}${attributes}${use?.note === undefined ? '' : ` // ${use.note}`}\n`;
}

const isSameSet = (a: string[], b: string[]) => a.length === b.length && a.every((each) => b.includes(each));

/** Picks a field name not yet used on the model: the plain name, else one that names the columns. */
function claim(used: Set<string>, base: string, columns: string[]): string {
  const name = used.has(base) ? `${base}_by_${columns.join('_')}` : base;
  used.add(name);
  return name;
}

function renderIndexLine(table: Table, index: TableIndex): string {
  const columns = index.columns.map((column) => `${buildFieldName(resolveColumnName(table, column.columnId))}${column.direction === 'desc' ? '(sort: Desc)' : ''}`).join(', ');
  const name = index.name === undefined ? '' : `, map: ${JSON.stringify(index.name)}`;
  return `  @@${index.unique ? 'unique' : 'index'}([${columns}]${name})\n`;
}

function renderModelBlock(table: Table, links: Link[], logical: Link[], databases: Databases, tableId: string, tables: Tables, plan: EnumPlan): string {
  const key = primaryKeyOf(table);
  const used = new Set(table.columns.map((column) => buildFieldName(column.name)));
  const lines = table.columns.map((column) => renderColumnLine(column, key, plan.useFor(tableId, column.name)));

  for (const link of links.filter((each) => each.owner === tableId)) {
    const optional = link.columns.some((name) => table.columns.find((column) => column.name === name)?.nullable);
    const field = claim(used, link.target.name, link.columns);
    const onDelete = link.foreignKey.onDelete ? `, onDelete: ${link.foreignKey.onDelete}` : '';
    lines.push(
      `  ${field} ${buildModelName(link.target.name)}${optional ? '?' : ''} @relation(${JSON.stringify(buildRelationName(link))}, fields: [${link.columns.map(buildFieldName).join(', ')}], references: [${link.targetColumns.map(buildFieldName).join(', ')}]${onDelete})\n`,
    );
  }
  for (const link of links.filter((each) => each.targetId === tableId)) {
    const ownerKey = primaryKeyOf(link.ownerTable);
    const single = isSameSet(link.columns, ownerKey);
    const field = claim(used, link.ownerTable.name, link.columns);
    lines.push(`  ${field} ${buildModelName(link.ownerTable.name)}${single ? '?' : '[]'} @relation(${JSON.stringify(buildRelationName(link))})\n`);
  }
  for (const link of logical.filter((each) => each.owner === tableId)) {
    const database = databases[link.target.databaseId]?.name ?? 'another database';
    lines.push(
      `  // logical reference to ${database}.${link.target.name}(${link.targetColumns.join(', ')}): not enforced by the database\n`,
    );
  }

  const blockLines: string[] = [];
  if (key.length > 1) blockLines.push(`  @@id([${key.map(buildFieldName).join(', ')}])\n`);
  const indexes = table.indexes ?? [];
  for (const link of [...links, ...logical].filter((each) => each.owner === tableId)) {
    // An explicit index that starts with the foreign-key columns serves the lookup already.
    const covered = indexes.some((index) => isPrefixOf(link.columns, index.columns.map((column) => resolveColumnName(table, column.columnId))));
    if (!isPrefixOf(link.columns, key) && !covered) blockLines.push(`  @@index([${link.columns.map(buildFieldName).join(', ')}])\n`);
  }
  for (const index of indexes) blockLines.push(renderIndexLine(table, index));
  blockLines.push(`  @@map(${JSON.stringify(table.name)})\n`);
  return `${buildDocLines(tables[tableId]!.description, '')}model ${buildModelName(tables[tableId]!.name)} {\n${lines.join('')}\n${blockLines.join('')}}\n\n`;
}

/** Two tables such as user_profile and UserProfile make one model, which Prisma refuses without naming the tables. */
function refuseSharedModelNames(names: readonly string[]): void {
  const owners = new Map<string, string>();
  for (const name of names) {
    const model = buildModelName(name);
    const owner = owners.get(model);
    if (owner !== undefined && owner !== name) throw new Error(`the tables ${owner} and ${name} both become the Prisma model ${model}; rename one of them in Genara`);
    owners.set(model, name);
  }
}

/**
 * All tables of the databases in one SQLite file as a Prisma schema. Foreign keys inside the file are real relations; a key into
 * a database in another file stays a plain column. Without a database only the generator and datasource remain.
 */
export function renderSchema(databaseIds: readonly string[] | undefined, tables: Tables, databases: Databases, enums: Enums = {}): string {
  if (databaseIds === undefined) return HEADER;
  const { own, links, logical, plan } = planGroup(databaseIds, tables, enums);
  refuseSharedModelNames(own.map(([, table]) => table.name));
  return HEADER + plan.blocks + own.map(([id, table]) => renderModelBlock(table, links, logical, databases, id, tables, plan)).join('');
}
