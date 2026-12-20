import { listColumnNames, type ForeignKey, type Table } from '@genara-io/model';
import { planEnums, type Enums } from './enums.js';

type Tables = Record<string, Table>;

// Splits a snake_case table name into PascalCase words: "order_item" → "OrderItem".
export const buildModelName = (table: string): string =>
  table
    // One or more underscores: the word separator in a snake_case name.
    .split(/_+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('') || 'Table';

export type Link = { owner: string; ownerTable: Table; foreignKey: ForeignKey; columns: string[]; targetColumns: string[]; targetId: string; target: Table };

export const buildRelationName = (link: Link) => `${link.ownerTable.name}_${link.columns.join('_')}_fkey`;
export const isPrefixOf = (columns: string[], key: string[]) => columns.every((column, index) => key[index] === column);
/** The tables of the databases that share one file, in name order, their foreign keys split into real ones (both ends in the file) and logical references (the other end is in another file), and the enum plan. */
export function planGroup(databaseIds: readonly string[], tables: Tables, enums: Enums = {}) {
  const members = new Set(databaseIds);
  const own = Object.entries(tables)
    .filter(([, table]) => members.has(table.databaseId))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));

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

  const plan = planEnums(own, enums, new Set(own.map(([, table]) => buildModelName(table.name))));
  return { own, links, logical, plan };
}
