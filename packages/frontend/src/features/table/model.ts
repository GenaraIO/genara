import { TABLE_ISSUES, primaryKeyIdsOf, tableIssues, type DatabaseKind, type Table } from "@genara-io/model";
import { translate, type ErrorCode } from "@/i18n";
import type { SelectOption } from "@/components/ui";
import { collectEnumColumnIssues, listEnumColumnTypes } from "@/features/enum/model";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { EnumResponse } from "@core/schemas/enum";
import type { ColumnType, OnDelete, TableBody, TableColumn, TableIndex, TableResponse } from "@core/schemas/table";

export type ColumnDraft = TableColumn & { reference: string };
export type TableDraft = {
  name: string;
  description: string;
  columns: ColumnDraft[];
  onDelete: Record<string, OnDelete | "">;
  indexes: TableIndex[];
};
type DatabaseRef = { id: string; name: string; kind?: DatabaseKind };

// Rows without a name are editing noise, not content the user would miss.
export const tableFingerprint = (draft: TableDraft): string =>
  JSON.stringify({
    name: draft.name.trim(),
    description: draft.description.trim(),
    columns: draft.columns.filter((column) => column.name.trim()),
    onDelete: draft.onDelete,
    indexes: draft.indexes,
  });

export const untitledTable = (): string => translate("table", "untitled");

// The id a new column keeps for good: references and indexes name the column by it, a rename leaves them alone.
export const newColumnKey = (): string => globalThis.crypto.randomUUID();

const SEPARATOR = "::";
export const referenceValue = (tableId: string, columnId: string): string => `${tableId}${SEPARATOR}${columnId}`;
const parseReference = (value: string): { tableId: string; columnId: string } | null => {
  const at = value.indexOf(SEPARATOR);
  return at < 0 ? null : { tableId: value.slice(0, at), columnId: value.slice(at + SEPARATOR.length) };
};

export const primaryKeyOf = (table: Pick<TableResponse, "columns">): string[] =>
  table.columns.filter((column) => column.primaryKey).map((column) => column.name);

export const isLogical = (databaseId: string, target: Pick<TableResponse, "databaseId">): boolean => target.databaseId !== databaseId;

export function toDraft(table: TableResponse | undefined): TableDraft {
  if (!table) {
    return { name: "", description: "", columns: [{ id: newColumnKey(), name: "id", type: "uuid", primaryKey: true, reference: "" }], onDelete: {}, indexes: [] };
  }
  const references = new Map<string, string>();
  const onDelete: TableDraft["onDelete"] = {};
  for (const foreignKey of table.foreignKeys) {
    foreignKey.columnIds.forEach((columnId, position) => {
      references.set(columnId, referenceValue(foreignKey.targetTableId, foreignKey.targetColumnIds[position] ?? ""));
    });
    if (foreignKey.onDelete) onDelete[foreignKey.targetTableId] = foreignKey.onDelete;
  }
  return {
    name: table.name,
    description: table.description ?? "",
    columns: table.columns.map((column) => ({ ...column, reference: references.get(column.id) ?? "" })),
    onDelete,
    indexes: table.indexes ?? [],
  };
}

/** Columns pointing into the same table form one foreign key, ordered like the target's primary key. */
export function fromDraft(draft: TableDraft, tables: TableResponse[], databaseId: string): TableBody {
  const byTarget = new Map<string, { own: string; target: string }[]>();
  for (const column of draft.columns) {
    const reference = parseReference(column.reference);
    if (!reference) continue;
    byTarget.set(reference.tableId, [...(byTarget.get(reference.tableId) ?? []), { own: column.id, target: reference.columnId }]);
  }

  const foreignKeys = [...byTarget.entries()].map(([targetTableId, pairs]) => {
    const target = tables.find((table) => table.id === targetTableId);
    const order = target ? primaryKeyIdsOf(target) : pairs.map((pair) => pair.target);
    const sorted = [...pairs].sort((a, b) => order.indexOf(a.target) - order.indexOf(b.target));
    const onDelete = draft.onDelete[targetTableId];
    const enforced = target !== undefined && !isLogical(databaseId, target);
    return {
      columnIds: sorted.map((pair) => pair.own),
      targetTableId,
      targetColumnIds: sorted.map((pair) => pair.target),
      ...(enforced && onDelete ? { onDelete } : {}),
    };
  });

  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    columns: draft.columns.map(({ reference: _reference, ...column }) => ({
      ...column,
      name: column.name.trim(),
      ...(column.default?.trim() ? { default: column.default.trim() } : { default: undefined }),
      ...(column.description?.trim() ? { description: column.description.trim() } : { description: undefined }),
    })),
    foreignKeys,
    indexes: draft.indexes,
  };
}

/** The index with a column switched in (at the end) or out; the last column stays, an index is never empty. */
export function toggleIndexColumn(index: TableIndex, columnId: string): TableIndex {
  if (!index.columns.some((column) => column.columnId === columnId)) return { ...index, columns: [...index.columns, { columnId }] };
  if (index.columns.length === 1) return index;
  return { ...index, columns: index.columns.filter((column) => column.columnId !== columnId) };
}

/** Ascending is the default and is written as no direction at all. */
export function flipIndexDirection(index: TableIndex, columnId: string): TableIndex {
  return {
    ...index,
    columns: index.columns.map((column) => {
      if (column.columnId !== columnId) return column;
      return column.direction === "desc" ? { columnId } : { columnId, direction: "desc" };
    }),
  };
}

/** A removed column leaves its indexes; one left without any column goes with it. */
export function dropFromIndexes(indexes: TableIndex[], columnId: string): TableIndex[] {
  return indexes
    .map((index) => ({ ...index, columns: index.columns.filter((column) => column.columnId !== columnId) }))
    .filter((index) => index.columns.length > 0);
}

const ISSUE_CODES: Record<keyof typeof TABLE_ISSUES, ErrorCode> = {
  databaseMissing: "ERR_DATABASE_NOT_FOUND",
  documentDatabase: "ERR_CLIENT_TABLE_DOCUMENT_DATABASE",
  nameTaken: "ERR_TABLE_NAME_TAKEN",
  columnDuplicate: "ERR_CLIENT_TABLE_COLUMN_DUPLICATE",
  columnIdDuplicate: "ERR_TABLE_INVALID",
  keyNullable: "ERR_CLIENT_TABLE_KEY_NULLABLE",
  keyMissing: "ERR_CLIENT_TABLE_KEY_MISSING",
  foreignColumnMissing: "ERR_CLIENT_TABLE_REFERENCE_INCOMPLETE",
  targetMissing: "ERR_TABLE_NOT_FOUND",
  partialKey: "ERR_CLIENT_TABLE_REFERENCE_INCOMPLETE",
  columnCount: "ERR_CLIENT_TABLE_REFERENCE_INCOMPLETE",
  typeMismatch: "ERR_CLIENT_TABLE_REFERENCE_TYPE",
  logicalOnDelete: "ERR_CLIENT_TABLE_LOGICAL_ON_DELETE",
  setNullNeedsNullable: "ERR_CLIENT_TABLE_SET_NULL",
  indexColumnMissing: "ERR_CLIENT_TABLE_INDEX_COLUMN_MISSING",
  indexColumnDuplicate: "ERR_CLIENT_TABLE_INDEX_COLUMN_DUPLICATE",
  indexDuplicate: "ERR_CLIENT_TABLE_INDEX_DUPLICATE",
  indexNameTaken: "ERR_CLIENT_TABLE_INDEX_NAME_TAKEN",
};
const codeOf = (message: string): ErrorCode => {
  const key = (Object.keys(TABLE_ISSUES) as (keyof typeof TABLE_ISSUES)[]).find((each) => TABLE_ISSUES[each] === message);
  return key ? ISSUE_CODES[key] : "ERR_TABLE_INVALID";
};

// A PostgreSQL identifier as the output quotes it: a letter or underscore first, then letters, digits, underscores; 63 at most.
const SQL_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

/** The specification's own rules as catalog codes, so the editor shows what the server would refuse. */
export function draftIssues(
  body: TableBody,
  ownId: string,
  databaseId: string,
  tables: TableResponse[],
  databases: DatabaseRef[],
  enums: EnumResponse[] = [],
): ErrorCode[] {
  const names = [body.name, ...body.columns.map((column) => column.name)];
  if (names.some((name) => !SQL_IDENTIFIER.test(name))) return ["ERR_CLIENT_TABLE_NAME_INVALID"];
  const others = Object.fromEntries(tables.filter((table) => table.id !== ownId).map((table) => [table.id, table]));
  // The enum rules are checked here, so the check does not depend on the bundled library knowing them.
  const plainColumns = body.columns.map(({ enumId: _enumId, enumValues: _enumValues, ...column }) => column);
  const issues = tableIssues(ownId, { ...body, columns: plainColumns, databaseId } as Table, {
    databases: Object.fromEntries(databases.map((database) => [database.id, database])),
    tables: others,
  });
  return [...new Set([...issues.map(([, message]) => codeOf(message)), ...collectEnumColumnIssues(body.columns, enums)])];
}

/** Every primary-key column of the same type, own database first, then other databases as logical references. */
export function referenceOptions(type: ColumnType, tables: TableResponse[], databases: DatabaseRef[], databaseId: string): SelectOption[] {
  const databaseName = (id: string) => databases.find((database) => database.id === id)?.name ?? translate("table", "unknownDatabase");
  const options: SelectOption[] = [];
  const sorted = [...tables].sort((a, b) => Number(isLogical(databaseId, a)) - Number(isLogical(databaseId, b)) || a.name.localeCompare(b.name));
  for (const table of sorted) {
    const logical = isLogical(databaseId, table);
    for (const column of table.columns.filter((each) => each.primaryKey && each.type === type)) {
      options.push({
        value: referenceValue(table.id, column.id),
        label: logical ? `${databaseName(table.databaseId)} › ${table.name}.${column.name}` : `${table.name}.${column.name}`,
        hint: primaryKeyOf(table).length > 1 ? translate("table", "compositeKey") : undefined,
        group: logical ? translate("table", "group.logical") : translate("table", "group.foreign"),
      });
    }
  }
  return options;
}

// The name a new table or column is offered: camelCase and PascalCase split at each upper-case letter, in lower case: "subjectRef" → "subject_ref".
export const toSqlName = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .slice(0, 63);

const PREDEFINED_TO_COLUMN: Record<string, ColumnType> = {
  string: "text",
  integer: "integer",
  // A binary floating-point number; MONEY below stays an exact decimal.
  double: "float8",
  boolean: "boolean",
  unknown: "jsonb",
  money: "decimal",
  email: "text",
  uuid: "uuid",
};

/** A list of plain values: it moves into a table of its own, one row per value. A list of references is a join table, or stays JSON without a target. */
export const isListField = (field: DataTypeResponse["fields"][number]): boolean => field.isArray && !field.isReference;

/** The table a reference points at, and the single-column primary key the foreign key follows. */
export type ReferenceTarget = { tableName: string; tableId: string; keyId: string; keyName: string; keyType: ColumnType };

// A name that already ends in _id keeps it (customer_id), any other gets the suffix (customer becomes customer_id).
const ID_SUFFIX = /_id$/;
export const referenceColumnName = (fieldName: string): string => {
  const name = toSqlName(fieldName);
  return ID_SUFFIX.test(name) ? name : `${name}_id`.slice(0, 63);
};

/** A DTO field as a column: a field with an enum is an enum column, a reference with a target is a foreign-key column, one without stays JSON, unknown plugin types fall back to text. A list field gives the column of one value. */
export function columnForField(field: DataTypeResponse["fields"][number], target?: ReferenceTarget, enums: EnumResponse[] = []): Omit<ColumnDraft, "id"> {
  const base = { name: toSqlName(field.name), reference: "", nullable: !field.isRequired || field.isNullable === true || undefined };
  const enumTarget = field.enumId ? enums.find((each) => each.id === field.enumId) : undefined;
  if (enumTarget && !field.isReference && !field.isArray) {
    const subset = field.enumValues && field.enumValues.length > 0 ? { enumValues: field.enumValues } : {};
    return { ...base, type: listEnumColumnTypes(enumTarget.kind)[0]!, enumId: enumTarget.id, ...subset };
  }
  if (field.isReference && target && !field.isArray) {
    return { ...base, name: referenceColumnName(field.name), type: target.keyType, reference: referenceValue(target.tableId, target.keyId) };
  }
  if (field.isReference) return { ...base, type: "jsonb" };
  return { ...base, type: PREDEFINED_TO_COLUMN[field.type] ?? "text" };
}

/** The type a data type's table gets as primary key: its own id field, else a uuid id column. */
export function plannedKey(dataType: DataTypeResponse): { name: string; type: ColumnType } {
  const own = dataType.fields.find((field) => toSqlName(field.name) === "id" && !field.isReference && !field.isArray);
  return { name: "id", type: own ? (PREDEFINED_TO_COLUMN[own.type] ?? "text") : "uuid" };
}

/** The first free table name for a data type: its SQL form, then _2, _3, … */
export function suggestedName(typeName: string, databaseId: string, tables: Pick<TableResponse, "databaseId" | "name">[]): string {
  const base = toSqlName(typeName);
  const taken = new Set(tables.filter((table) => table.databaseId === databaseId).map((table) => table.name.toLowerCase()));
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}_${n}`;
  return name;
}

/** Columns with a primary key: an existing `id` column becomes it, otherwise a uuid `id` goes in front. */
export function withPrimaryKey(columns: ColumnDraft[]): ColumnDraft[] {
  if (columns.some((column) => column.primaryKey)) return columns;
  if (columns.some((column) => column.name === "id"))
    return columns.map((column) => (column.name === "id" ? { ...column, primaryKey: true, nullable: undefined } : column));
  return [{ id: newColumnKey(), name: "id", type: "uuid", primaryKey: true, reference: "" }, ...columns];
}

/** Data types no table is named after yet, in this or any other database. */
export function unstoredDataTypes(dataTypes: DataTypeResponse[], tables: Pick<TableResponse, "name">[]): DataTypeResponse[] {
  const names = new Set(tables.map((table) => toSqlName(table.name)));
  return dataTypes.filter((dataType) => !names.has(toSqlName(dataType.name)));
}

type ResourceView = {
  id: string;
  name: string;
  access: { serviceId: string; level: "read" | "readwrite" }[];
};
type ServiceRef = { id: string; name: string };

export type DatabaseRow = {
  id: string;
  name: string;
  tableNames: string[];
  usedBy: { name: string; level: "read" | "readwrite" }[];
};

/** One row per database: its table names and the services connected to it. */
export function databaseRows(resources: ResourceView[], tables: Pick<TableResponse, "databaseId" | "name">[], services: ServiceRef[]): DatabaseRow[] {
  const serviceName = (id: string) => services.find((service) => service.id === id)?.name ?? id;
  return resources.map((resource) => ({
    id: resource.id,
    name: resource.name,
    tableNames: tables
      .filter((table) => table.databaseId === resource.id)
      .map((table) => table.name)
      .sort(),
    usedBy: resource.access.map((entry) => ({ name: serviceName(entry.serviceId), level: entry.level })).sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/** Search over the database name, its tables and the services that use it, case-insensitive. */
export const matchesSearch = (row: DatabaseRow, query: string): boolean => {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [row.name, ...row.tableNames, ...row.usedBy.map((use) => use.name)].some((text) => text.toLowerCase().includes(needle));
};
