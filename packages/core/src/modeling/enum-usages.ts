import {
  collectEnumUseIssues,
  fieldPaths,
  listEnumColumnTypes,
  type CollectionField,
  type Column,
  type EnumDefinition,
} from '@genara-io/model';
import type { Prisma } from '../../../../services/genara-oss/prisma/project-db/generated/prisma/client';

export type EnumShape = Pick<EnumDefinition, 'name' | 'kind' | 'members'>;

// A column or field that names the enum, by what the user sees: table and column, collection and path, data type and field.
export type EnumUsage = {
  kind: 'column' | 'field' | 'collectionField';
  id: string;
  label: string;
  use: { enumId: string; enumValues?: (string | number)[] };
  columnType?: string;
  // The BSON type of a collection field; it must stay string for a string enum and number for a number enum.
  bsonType?: string;
};

type UsageClient = Pick<Prisma.TransactionClient, 'databaseTable' | 'databaseCollection' | 'field'>;

// Columns and collection fields sit in JSON columns, so those rows are read and searched.
export async function findEnumUsages(client: UsageClient, projectId: string, id: string): Promise<EnumUsage[]> {
  const [tables, collections, fields] = await Promise.all([
    client.databaseTable.findMany({ where: { project_id: projectId }, select: { id: true, name: true, columns: true } }),
    client.databaseCollection.findMany({ where: { project_id: projectId }, select: { id: true, name: true, fields: true } }),
    client.field.findMany({ where: { project_id: projectId, enum_id: id }, select: { id: true, name: true, enum_values: true, data_type: { select: { name: true } } } }),
  ]);
  const columns = tables.flatMap((table) =>
    (table.columns as Column[])
      .filter((column) => column.enumId === id)
      .map((column): EnumUsage => ({
        kind: 'column',
        id: table.id,
        label: `${table.name}.${column.name}`,
        use: { enumId: id, ...(column.enumValues ? { enumValues: column.enumValues } : {}) },
        columnType: column.type,
      })),
  );
  const fromFields = fields.map(
    (field): EnumUsage => ({
      kind: 'field',
      id: field.id,
      label: `${field.data_type.name}.${field.name}`,
      use: { enumId: id, ...(field.enum_values ? { enumValues: field.enum_values as (string | number)[] } : {}) },
    }),
  );
  const fromCollections = collections.flatMap((collection) =>
    [...fieldPaths(collection.fields as CollectionField[])]
      .filter(([, field]) => (field as { enumId?: string }).enumId === id)
      .map(([path, field]): EnumUsage => {
        const { enumValues } = field as { enumValues?: (string | number)[] };
        return {
          kind: 'collectionField',
          id: collection.id,
          label: `${collection.name}.${path}`,
          use: { enumId: id, ...(enumValues ? { enumValues } : {}) },
          bsonType: field.type === 'array' ? (field.items ?? 'string') : field.type,
        };
      }),
  );
  return [...columns, ...fromCollections, ...fromFields];
}

// A removed value or a changed kind strands the usages this returns.
export function findBrokenUsages(usages: EnumUsage[], id: string, next: EnumShape): EnumUsage[] {
  return usages.filter((usage) => {
    const typeBroken = usage.columnType !== undefined && !listEnumColumnTypes(next.kind).includes(usage.columnType);
    const bsonBroken = usage.bsonType !== undefined && usage.bsonType !== next.kind;
    return typeBroken || bsonBroken || collectEnumUseIssues(usage.use, { enums: { [id]: next } }).length > 0;
  });
}
