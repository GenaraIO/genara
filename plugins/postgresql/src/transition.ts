import { createHash } from 'node:crypto';
import type { Table } from '@genara-io/model';
import type { Enums } from './enums.js';
import { buildColumnDefinition, buildCreateEnum, planSchema, quote, quoteList, quoteText, type PlannedColumn, type PlannedTable } from './migration.js';

type Tables = Record<string, Table>;
type LossTable = { name: string; columns: { id: string; name: string }[] };
type Pair = { id: string; before: PlannedTable; now: PlannedTable };

// Every non-digit of an ISO timestamp goes, so 2026-11-25T08:00:00.000Z keeps its digits in order.
const NON_DIGITS = /\D/g;

/** `<yyyymmddhhmmss of the spec>_genara_<8 hex of the SQL>`: sorts after the migrations before it and is the same for the same step. */
export function buildMigrationName(updatedAt: unknown, sql: string): string {
  const date = new Date(updatedAt as string);
  const stamp = Number.isNaN(date.getTime()) ? '00000000000000' : date.toISOString().replace(NON_DIGITS, '').slice(0, 14);
  return `${stamp}_genara_${createHash('sha256').update(sql).digest('hex').slice(0, 8)}`;
}

const sameList = (left: string[], right: string[]): boolean => left.length === right.length && left.every((each, index) => right[index] === each);

/** Renames in two steps when a new name is still held by another old one, so a swap of two names works. */
function buildRenames(renames: { from: string; to: string }[], held: Set<string>, rename: (from: string, to: string) => string): string[] {
  if (!renames.some((each) => held.has(each.to))) return renames.map((each) => rename(each.from, each.to));
  const parked = renames.map((each, index) => ({ ...each, parked: `_genara_rename_${index}` }));
  return [...parked.map((each) => rename(each.from, each.parked)), ...parked.map((each) => rename(each.parked, each.to))];
}

// A cast through text, which every enum type and every scalar type takes, keeps the stored values.
function buildCast(column: string, before: PlannedColumn, now: PlannedColumn): string {
  const list = now.type.endsWith('[]');
  const viaText = before.enumName !== undefined || now.enumName !== undefined ? `::${list ? 'text[]' : 'text'}` : '';
  return `${quote(column)}${viaText}::${now.type}`;
}

function buildColumnChanges(table: string, before: PlannedColumn, now: PlannedColumn, retyped: Set<string>): string[] {
  const alter = (clause: string) => `ALTER TABLE ${quote(table)} ALTER COLUMN ${quote(now.name)} ${clause};`;
  const typeChanged = before.type !== now.type || (now.enumName !== undefined && retyped.has(now.enumName));
  const steps: string[] = [];
  // A default typed with the old type would block the cast; it comes back after.
  if (typeChanged && before.default !== undefined) steps.push(alter('DROP DEFAULT'));
  if (typeChanged) steps.push(alter(`SET DATA TYPE ${now.type} USING (${buildCast(now.name, before, now)})`));
  if (before.notNull !== now.notNull) steps.push(alter(now.notNull ? 'SET NOT NULL' : 'DROP NOT NULL'));
  if (now.default !== undefined && (typeChanged || before.default !== now.default)) steps.push(alter(`SET DEFAULT ${now.default}`));
  else if (now.default === undefined && before.default !== undefined && !typeChanged) steps.push(alter('DROP DEFAULT'));
  return steps;
}

const buildComment = (target: string, comment: string | undefined): string => `COMMENT ON ${target} IS ${comment === undefined ? 'NULL' : quoteText(comment)};`;

/** What a step loses for good, in the words of Prisma: a table or a column that is gone takes its data along. */
function listLosses(before: ReadonlyMap<string, LossTable>, now: ReadonlyMap<string, LossTable>): string[] {
  return [...before].flatMap(([id, table]) => {
    const next = now.get(id);
    if (next === undefined) return [`You are about to drop the \`${table.name}\` table. If the table is not empty, all the data it contains will be lost.`];
    return table.columns
      .filter((column) => !next.columns.some((each) => each.id === column.id))
      .map((column) => `You are about to drop the column \`${column.name}\` on the \`${table.name}\` table. All the data in the column will be lost.`);
  });
}

// The block Prisma puts on top of a migration that loses data; `genara pull` reads it too.
const buildWarnings = (losses: string[]): string => (losses.length === 0 ? '' : `/*\n  Warnings:\n\n${losses.map((loss) => `  - ${loss}\n`).join('')}\n*/\n`);

// One line of that block.
const WARNING = /^ {2}- (You are about to drop .+)$/gm;

export const readLosses = (sql: string): string[] => (sql.startsWith('/*\n  Warnings:\n') ? [...sql.slice(0, sql.indexOf('*/')).matchAll(WARNING)].map((match) => match[1]!) : []);

/**
 * The migration that takes a group from the tables of `before` to those of `now`, or an empty string when nothing changed.
 * Tables and columns match by id, so a rename keeps the data. Order: foreign keys and changed enum types out of the way,
 * tables dropped and renamed, then per table drops, renames, alters and adds, new tables, indexes, comments, foreign keys, old types.
 */
export function renderTransition(databaseIds: readonly string[], before: Tables, now: Tables, enumsBefore: Enums = {}, enumsNow: Enums = {}): string {
  const old = planSchema(databaseIds, before, enumsBefore);
  const next = planSchema(databaseIds, now, enumsNow);
  const pairs: Pair[] = [...next.tables].flatMap(([id, table]) => (old.tables.has(id) ? [{ id, before: old.tables.get(id)!, now: table }] : []));
  const created = [...next.tables].filter(([id]) => !old.tables.has(id)).map(([, table]) => table);
  const dropped = [...old.tables].filter(([id]) => !next.tables.has(id)).map(([, table]) => table);
  const keyChanged = new Set(pairs.filter((pair) => !sameList(pair.before.keyIds, pair.now.keyIds)).map((pair) => pair.id));
  const blocks: string[] = [];

  const keptForeignKeys = new Set(
    pairs.flatMap((pair) =>
      pair.now.foreignKeys
        .filter((foreignKey) => !keyChanged.has(foreignKey.targetId) && pair.before.foreignKeys.some((each) => each.name === foreignKey.name && each.sql === foreignKey.sql))
        .map((foreignKey) => `${pair.id}\u0000${foreignKey.name}`),
    ),
  );
  for (const [id, table] of old.tables) {
    for (const foreignKey of table.foreignKeys) {
      if (!keptForeignKeys.has(`${id}\u0000${foreignKey.name}`)) blocks.push(`-- DropForeignKey\nALTER TABLE ${quote(table.name)} DROP CONSTRAINT ${quote(foreignKey.name)};`);
    }
  }

  // A changed enum type steps aside under _old; its columns move to the new type below, then it goes.
  const retyped = new Set([...next.enumTypes].filter(([name, values]) => old.enumTypes.has(name) && !sameList(old.enumTypes.get(name)!, values)).map(([name]) => name));
  for (const name of retyped) blocks.push(`-- AlterEnum\nALTER TYPE ${quote(name)} RENAME TO ${quote(`${name}_old`)};`);
  for (const [name, values] of next.enumTypes) if (!old.enumTypes.has(name) || retyped.has(name)) blocks.push(buildCreateEnum(name, values).trimEnd());

  for (const table of dropped) blocks.push(`-- DropTable\nDROP TABLE ${quote(table.name)};`);

  const tableRenames = pairs.filter((pair) => pair.before.name !== pair.now.name).map((pair) => ({ from: pair.before.name, to: pair.now.name }));
  const keptNames = new Set(pairs.map((pair) => pair.before.name));
  const renamed = buildRenames(tableRenames, keptNames, (from, to) => `ALTER TABLE ${quote(from)} RENAME TO ${quote(to)};`);
  // The key index carries the table name; renaming the index renames its constraint too.
  const keyRenames = buildRenames(
    tableRenames.map((each) => ({ from: `${each.from}_pkey`, to: `${each.to}_pkey` })),
    new Set([...keptNames].map((name) => `${name}_pkey`)),
    (from, to) => `ALTER INDEX ${quote(from)} RENAME TO ${quote(to)};`,
  );
  if (renamed.length > 0) blocks.push(['-- RenameTable', ...renamed, ...keyRenames].join('\n'));

  const drops: string[] = [];
  const columnSteps: string[] = [];
  const adds: string[] = [];
  const indexes: string[] = [];
  const comments: string[] = [];
  for (const { id, before: was, now: is } of pairs) {
    const table = is.name;
    const keptChecks = new Set(is.checks.filter((check) => was.checks.some((each) => each.name === check.name && each.sql === check.sql)).map((check) => check.name));
    for (const check of was.checks) if (!keptChecks.has(check.name)) drops.push(`ALTER TABLE ${quote(table)} DROP CONSTRAINT ${quote(check.name)};`);
    const keptIndexes = new Set(is.indexes.filter((index) => was.indexes.some((each) => each.name === index.name && each.sql === index.sql)).map((index) => index.name));
    for (const index of was.indexes) if (!keptIndexes.has(index.name)) drops.push(`DROP INDEX ${quote(index.name)};`);
    if (keyChanged.has(id)) drops.push(`ALTER TABLE ${quote(table)} DROP CONSTRAINT ${quote(`${table}_pkey`)};`);
    for (const column of was.columns) if (!is.columns.some((each) => each.id === column.id)) drops.push(`ALTER TABLE ${quote(table)} DROP COLUMN ${quote(column.name)};`);

    const kept = is.columns.flatMap((column) => {
      const previous = was.columns.find((each) => each.id === column.id);
      return previous === undefined ? [] : [{ before: previous, now: column }];
    });
    const columnRenames = kept.filter((pair) => pair.before.name !== pair.now.name).map((pair) => ({ from: pair.before.name, to: pair.now.name }));
    columnSteps.push(...buildRenames(columnRenames, new Set(kept.map((pair) => pair.before.name)), (from, to) => `ALTER TABLE ${quote(table)} RENAME COLUMN ${quote(from)} TO ${quote(to)};`));
    for (const pair of kept) columnSteps.push(...buildColumnChanges(table, pair.before, pair.now, retyped));

    for (const column of is.columns) if (!was.columns.some((each) => each.id === column.id)) adds.push(`ALTER TABLE ${quote(table)} ADD COLUMN ${buildColumnDefinition(column)};`);
    if (keyChanged.has(id)) adds.push(`ALTER TABLE ${quote(table)} ADD CONSTRAINT ${quote(`${table}_pkey`)} PRIMARY KEY (${quoteList(is.keyNames, ',')});`);
    for (const check of is.checks) if (!keptChecks.has(check.name)) adds.push(`ALTER TABLE ${quote(table)} ADD CONSTRAINT ${quote(check.name)} ${check.sql};`);
    for (const index of is.indexes) if (!keptIndexes.has(index.name)) indexes.push(index.sql.trimEnd());

    if (was.comment !== is.comment) comments.push(buildComment(`TABLE ${quote(table)}`, is.comment));
    for (const column of is.columns) {
      const previous = was.columns.find((each) => each.id === column.id);
      if (previous?.comment !== column.comment) comments.push(buildComment(`COLUMN ${quote(table)}.${quote(column.name)}`, column.comment));
    }
  }
  if (drops.length > 0) blocks.push(['-- AlterTable', ...drops].join('\n'));
  if (columnSteps.length > 0) blocks.push(['-- AlterTable', ...columnSteps].join('\n'));
  if (adds.length > 0) blocks.push(['-- AlterTable', ...adds].join('\n'));

  for (const table of created) {
    blocks.push(table.create.trimEnd());
    indexes.push(...table.indexes.map((index) => index.sql.trimEnd()));
    if (table.comment !== undefined) comments.push(buildComment(`TABLE ${quote(table.name)}`, table.comment));
    for (const column of table.columns) if (column.comment !== undefined) comments.push(buildComment(`COLUMN ${quote(table.name)}.${quote(column.name)}`, column.comment));
  }
  blocks.push(...indexes);
  if (comments.length > 0) blocks.push(['-- CreateComment', ...comments].join('\n'));
  for (const [id, table] of next.tables) {
    for (const foreignKey of table.foreignKeys) if (!keptForeignKeys.has(`${id}\u0000${foreignKey.name}`)) blocks.push(foreignKey.sql.trimEnd());
  }

  const gone = [...[...retyped].map((name) => `${name}_old`), ...[...old.enumTypes.keys()].filter((name) => !next.enumTypes.has(name))];
  for (const name of gone) blocks.push(`-- DropEnum\nDROP TYPE ${quote(name)};`);
  return blocks.length === 0 ? '' : `${buildWarnings(listLosses(old.tables, next.tables))}${blocks.join('\n\n')}\n`;
}
