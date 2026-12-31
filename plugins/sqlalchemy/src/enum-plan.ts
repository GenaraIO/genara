import type { Table } from '@genara-io/model';
import { planEnums, type EnumPlan, type Enums } from './enums';

// Own copy of the table and enum naming of genara/postgresql (a plugin imports no other plugin's code);
// a catalog-checks test feeds both the same specs.
type Tables = Record<string, Table>;

// Splits a snake_case table name into PascalCase words: "order_item" → "OrderItem".
export const modelName = (table: string): string =>
  table
    // A run of underscores is one word break.
    .split(/_+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('') || 'Table';

/** The tables of one database with their ids, sorted by name: the order models and enum names are picked in. */
export const listOwnTables = (databaseId: string, tables: Tables): [string, Table][] =>
  Object.entries(tables)
    .filter(([, table]) => table.databaseId === databaseId)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));

/** The enums of one database as Prisma names them: `prisma migrate` creates each PostgreSQL enum type under that name. */
export function planDatabaseEnums(databaseId: string, tables: Tables, enums: Enums = {}): EnumPlan {
  const own = listOwnTables(databaseId, tables);
  // Prisma keeps models and enums in one namespace.
  return planEnums(own, enums, new Set(own.map(([, table]) => modelName(table.name))));
}
