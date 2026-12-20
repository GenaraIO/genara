import { listColumnNames, type ForeignKey, type Table } from '@genara-io/model';
import { planEnums, type EnumPlan, type Enums } from './enums.js';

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

export const buildRelationName = (link: Link): string => `${link.ownerTable.name}_${link.columns.join('_')}_fkey`;
export const isPrefixOf = (columns: string[], key: string[]): boolean => columns.every((column, index) => key[index] === column);

/** The tables of the given databases with their ids, sorted by name: the order tables and enum names are picked in. */
export const listOwnTables = (databaseIds: string | readonly string[], tables: Tables): [string, Table][] => {
  const members = new Set(typeof databaseIds === 'string' ? [databaseIds] : databaseIds);
  return Object.entries(tables)
    .filter(([, table]) => members.has(table.databaseId))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));
};

/**
 * The enums of one database (or group) under the names Prisma gives them. The SQL creates each enum type under that name,
 * so a Prisma or SQLAlchemy client of the same database finds it.
 */
export function planDatabaseEnums(databaseIds: string | readonly string[], tables: Tables, enums: Enums = {}): EnumPlan {
  const own = listOwnTables(databaseIds, tables);
  // Prisma keeps models and enums in one namespace.
  return planEnums(own, enums, new Set(own.map(([, table]) => buildModelName(table.name))));
}

/** The tables of the databases in one PostgreSQL database, their foreign keys split into real ones (both ends inside) and logical references (the other end elsewhere), and the enum plan. */
export function planGroup(databaseIds: readonly string[], tables: Tables, enums: Enums = {}) {
  const members = new Set(databaseIds);
  const own = listOwnTables(databaseIds, tables);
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
  return { own, links, logical, plan: planDatabaseEnums(databaseIds, tables, enums) };
}
