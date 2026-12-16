import type { Table, TableColumn, TableForeignKey, TableIndex } from './api';
import { toSqlName } from './sql-names';

type GivenColumn = Omit<TableColumn, 'id'> & { id?: string; unique?: boolean };
type GivenForeignKey = Omit<TableForeignKey, 'targetColumnIds'> & { targetColumnIds?: string[] };
export type GivenTableRefs = { columns?: GivenColumn[]; foreignKeys?: GivenForeignKey[]; indexes?: TableIndex[] };

// A reference is a column id, or else the name of a column, also in the SQL form the tools rename it to (bookId finds book_id).
const pickColumnId = (columns: Pick<TableColumn, 'id' | 'name'>[], ref: string): string =>
  columns.some((column) => column.id === ref) ? ref : (columns.find((column) => column.name === ref || column.name === toSqlName(ref))?.id ?? ref);

const pickTable = (tables: Table[], ref: string): Table | undefined => {
  const byId = tables.find((table) => table.id === ref);
  if (byId) return byId;
  for (const name of new Set([ref, toSqlName(ref)])) {
    const named = tables.filter((table) => table.name === name);
    if (named.length === 1) return named[0];
  }
  return undefined;
};

/**
 * Lets a caller name columns and tables instead of ids: a column without id keeps the stored id of its name (or gets a new one),
 * foreign keys and indexes may name columns, a foreign key may name its target table and leave out the target columns (its primary key).
 * A reference that matches nothing stays as given, so the project service still reports it.
 */
export function resolveTableRefs<T extends GivenTableRefs>(input: T, stored: TableColumn[], tables: Table[], storedIndexes: TableIndex[] = []): Omit<T, 'columns' | 'foreignKeys' | 'indexes'> & { columns?: TableColumn[]; foreignKeys?: TableForeignKey[]; indexes?: TableIndex[] } {
  const columns = input.columns?.map(({ unique: _unique, ...column }) => ({ ...column, id: column.id ?? stored.find((each) => each.name === column.name)?.id ?? crypto.randomUUID() }));
  const own = columns ?? stored;
  const foreignKeys = input.foreignKeys?.map((foreignKey) => {
    const target = pickTable(tables, foreignKey.targetTableId);
    const targetColumns = target?.columns ?? [];
    return {
      ...foreignKey,
      columnIds: foreignKey.columnIds.map((ref) => pickColumnId(own, ref)),
      targetTableId: target?.id ?? foreignKey.targetTableId,
      targetColumnIds: foreignKey.targetColumnIds?.length
        ? foreignKey.targetColumnIds.map((ref) => pickColumnId(targetColumns, ref))
        : targetColumns.filter((column) => column.primaryKey).map((column) => column.id),
    };
  });
  const given = input.indexes?.map((index) => ({ ...index, columns: index.columns.map((entry) => ({ ...entry, columnId: pickColumnId(own, entry.columnId) })) }));
  const indexes = addColumnUniques(input.columns ?? [], columns ?? [], given, storedIndexes);
  return { ...input, ...(columns && { columns }), ...(foreignKeys && { foreignKeys }), ...(indexes && { indexes }) };
}

// `unique: true` on a column is short for a one-column unique index; the stored indexes stay when the call sends none.
function addColumnUniques(given: GivenColumn[], resolved: TableColumn[], indexes: TableIndex[] | undefined, storedIndexes: TableIndex[]): TableIndex[] | undefined {
  const ids = given.flatMap((column, at) => (column.unique ? [resolved[at]!.id] : []));
  if (ids.length === 0) return indexes;
  const base = indexes ?? storedIndexes;
  const covered = new Set(base.filter((index) => index.unique && index.columns.length === 1).map((index) => index.columns[0]!.columnId));
  return [...base, ...ids.filter((id) => !covered.has(id)).map((id) => ({ unique: true, columns: [{ columnId: id }] }))];
}
