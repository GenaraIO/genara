import { createHash } from 'node:crypto';
import type { Table } from '@genara-io/model';
import type { Enums } from './enums.js';
import { planTables, type PlannedTable } from './migration.js';

type Tables = Record<string, Table>;
type LossTable = { name: string; columns: { id: string; name: string }[] };

const quote = (name: string): string => `"${name}"`;

// Every non-digit of an ISO timestamp goes, so 2026-11-25T08:00:00.000Z keeps its digits in order.
const NON_DIGITS = /\D/g;

/** `<yyyymmddhhmmss of the spec>_genara_<8 hex of the SQL>`: sorts after the migrations before it and is the same for the same step. */
export function buildMigrationName(updatedAt: unknown, sql: string): string {
  const date = new Date(updatedAt as string);
  const stamp = Number.isNaN(date.getTime()) ? '00000000000000' : date.toISOString().replace(NON_DIGITS, '').slice(0, 14);
  return `${stamp}_genara_${createHash('sha256').update(sql).digest('hex').slice(0, 8)}`;
}

// The new table in place of the old one: columns match by id, so a rename keeps its data; a new column takes its default or stays NULL.
function buildRebuild(before: PlannedTable, now: PlannedTable): string {
  const kept = now.columns.flatMap((column) => {
    const old = before.columns.find((each) => each.id === column.id);
    return old === undefined ? [] : [{ now: column.name, old: old.name }];
  });
  const temporary = `new_${now.name}`;
  const copy =
    kept.length === 0 ? [] : [`INSERT INTO ${quote(temporary)} (${kept.map((each) => quote(each.now)).join(', ')}) SELECT ${kept.map((each) => quote(each.old)).join(', ')} FROM ${quote(before.name)};`];
  return [
    now.buildCreate(temporary).trimEnd(),
    ...copy,
    `DROP TABLE ${quote(before.name)};`,
    `ALTER TABLE ${quote(temporary)} RENAME TO ${quote(now.name)};`,
    ...now.indexes.map((index) => index.sql.trimEnd()),
  ].join('\n');
}

// Indexes of a table whose columns did not change: the ones that went are dropped, the new or changed ones created.
function buildIndexChanges(before: PlannedTable, now: PlannedTable): string[] {
  const kept = new Set(now.indexes.filter((index) => before.indexes.some((old) => old.name === index.name && old.sql === index.sql)).map((index) => index.name));
  const dropped = before.indexes.filter((old) => !kept.has(old.name)).map((old) => `-- DropIndex\nDROP INDEX ${quote(old.name)};`);
  const created = now.indexes.filter((index) => !kept.has(index.name)).map((index) => index.sql.trimEnd());
  return [...dropped, ...created];
}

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
 * The migration that takes a group of databases from the tables of `before` to those of `now`, or an empty string when nothing changed.
 * Tables match by id. A table whose CREATE TABLE text changed is rebuilt, the way Prisma does it, but with its CHECKs.
 */
export function renderTransition(databaseIds: readonly string[], before: Tables, now: Tables, enumsBefore: Enums = {}, enumsNow: Enums = {}): string {
  const old = planTables(databaseIds, before, enumsBefore);
  const next = planTables(databaseIds, now, enumsNow);
  const drops = [...old].filter(([id]) => !next.has(id)).map(([, table]) => `-- DropTable\nDROP TABLE ${quote(table.name)};`);
  const creates = [...next].filter(([id]) => !old.has(id)).flatMap(([, table]) => [table.create.trimEnd(), ...table.indexes.map((index) => index.sql.trimEnd())]);
  const changed = [...next].flatMap(([id, table]) => (old.has(id) ? [{ before: old.get(id)!, now: table }] : []));
  const rebuilt = changed.filter((pair) => pair.before.create !== pair.now.create);
  const indexed = changed.filter((pair) => pair.before.create === pair.now.create).flatMap((pair) => buildIndexChanges(pair.before, pair.now));
  const rebuilds =
    rebuilt.length === 0
      ? []
      : [['-- RedefineTables', 'PRAGMA defer_foreign_keys=ON;', 'PRAGMA foreign_keys=OFF;', ...rebuilt.map((pair) => buildRebuild(pair.before, pair.now)), 'PRAGMA foreign_key_check;', 'PRAGMA foreign_keys=ON;', 'PRAGMA defer_foreign_keys=OFF;'].join('\n')];
  const blocks = [...drops, ...creates, ...indexed, ...rebuilds];
  return blocks.length === 0 ? '' : `${buildWarnings(listLosses(old, next))}${blocks.join('\n\n')}\n`;
}
