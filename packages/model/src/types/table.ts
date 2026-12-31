import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";
import {
  resolveKind,
  type DatabaseEngine,
  type DatabaseKind,
} from "./resource";
import {
  ENUM_ISSUES,
  EnumValuesSchema,
  collectEnumUseIssues,
  listEnumColumnTypes,
  type EnumDefinition,
} from "./enum";

// Column types a generator maps to its database; data types stay DTOs and never land here.
export const COLUMN_TYPES = [
  "text",
  "uuid",
  "integer",
  "bigint",
  "boolean",
  "decimal",
  // 9.27.0: a binary floating-point number, PostgreSQL's double precision.
  "float8",
  "timestamptz",
  "date",
  "jsonb",
  "bytea",
] as const;

// Same referential actions as relations; across databases none applies, the reference is logical.
export const FOREIGN_KEY_ON_DELETE = [
  "Cascade",
  "Restrict",
  "NoAction",
  "SetNull",
] as const;

// A PostgreSQL identifier as the output quotes it: a letter or underscore first, then letters, digits, underscores; 63 at most.
const sqlIdentifierPattern = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

const identifier = (what: string) =>
  z
    .string()
    .trim()
    .regex(
      sqlIdentifierPattern,
      `${what} must be a SQL identifier (letters, digits, underscores) of at most 63 characters`,
    );

const idType = (what: string) =>
  z
    .string()
    .min(1, `${what} is required`)
    .max(100, `${what} must be less than 100 characters`)
    .trim()
    .regex(idPattern, `Invalid ${what} format`);

// A pin (<uuid>/<name>, which may start with a digit) or a path id, a slash and the list type id: "<uuid>/monolith-postgres/array".
const LIST_TYPE_PATTERN = /^[a-z0-9][a-z0-9/-]{1,127}\/[a-z][a-z0-9-]{1,31}$/;

const listTypeRef = z
  .string()
  .regex(LIST_TYPE_PATTERN, "Invalid list type reference");

export const ColumnSchema: z.ZodObject<{
  id: z.ZodString;
  name: z.ZodString;
  type: z.ZodEnum<{ [K in (typeof COLUMN_TYPES)[number]]: K }>;
  nullable: z.ZodOptional<z.ZodBoolean>;
  listType: z.ZodOptional<z.ZodString>;
  primaryKey: z.ZodOptional<z.ZodBoolean>;
  default: z.ZodOptional<z.ZodString>;
  description: z.ZodOptional<z.ZodString>;
  enumId: z.ZodOptional<z.ZodString>;
  enumValues: z.ZodOptional<typeof EnumValuesSchema>;
}> = z.object({
  id: idType("Column ID"),
  name: identifier("Column name"),
  type: z.enum(COLUMN_TYPES),
  nullable: z.boolean().optional(),
  listType: listTypeRef.optional(),
  primaryKey: z.boolean().optional(),
  default: z.string().trim().min(1).max(200).optional(),
  description: descriptionType,
  enumId: idType("Enum ID").optional(),
  enumValues: EnumValuesSchema.optional(),
});

/** Own columns pointing at the primary key of a target table, in the same order. */
export const ForeignKeySchema: z.ZodObject<{
  columnIds: z.ZodArray<z.ZodString>;
  targetTableId: z.ZodString;
  targetColumnIds: z.ZodArray<z.ZodString>;
  onDelete: z.ZodOptional<
    z.ZodEnum<{
      Cascade: "Cascade";
      Restrict: "Restrict";
      NoAction: "NoAction";
      SetNull: "SetNull";
    }>
  >;
}> = z.object({
  columnIds: z
    .array(idType("Column ID"))
    .min(1, "A foreign key needs at least one column"),
  targetTableId: idType("Target table ID"),
  targetColumnIds: z
    .array(idType("Column ID"))
    .min(1, "A foreign key needs at least one target column"),
  onDelete: z.enum(FOREIGN_KEY_ON_DELETE).optional(),
});

export const INDEX_DIRECTIONS = ["asc", "desc"] as const;

export const IndexColumnSchema: z.ZodObject<{
  columnId: z.ZodString;
  direction: z.ZodOptional<z.ZodEnum<{ asc: "asc"; desc: "desc" }>>;
}> = z.object({
  columnId: idType("Column ID"),
  direction: z.enum(INDEX_DIRECTIONS).optional(),
});

/** An index over own columns, in order; a unique one is also a constraint. Without `direction` a column is ascending. */
export const TableIndexSchema: z.ZodObject<{
  name: z.ZodOptional<z.ZodString>;
  unique: z.ZodBoolean;
  columns: z.ZodArray<typeof IndexColumnSchema>;
}> = z.object({
  name: identifier("Index name").optional(),
  unique: z.boolean(),
  columns: z
    .array(IndexColumnSchema)
    .min(1, "An index needs at least one column")
    .max(32),
});

/**
 * A table of one database. Which services use it is drawn in workflows. A foreign key into another
 * database's table is a logical reference: no constraint, no onDelete.
 */
export const TableSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  databaseId: z.ZodString;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  columns: z.ZodArray<typeof ColumnSchema>;
  foreignKeys: z.ZodArray<typeof ForeignKeySchema>;
  indexes: z.ZodOptional<z.ZodArray<typeof TableIndexSchema>>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  databaseId: idType("Database ID"),
  name: identifier("Table name"),
  description: descriptionType,
  columns: z.array(ColumnSchema).min(1, "A table needs at least one column"),
  foreignKeys: z.array(ForeignKeySchema),
  // Optional so a table stored before 9.9.0 stays valid; absent means no index beyond the key and foreign keys.
  indexes: z.array(TableIndexSchema).max(64).optional(),
});

export type Column = z.infer<typeof ColumnSchema>;
export type ForeignKey = z.infer<typeof ForeignKeySchema>;
export type IndexColumn = z.infer<typeof IndexColumnSchema>;
export type TableIndex = z.infer<typeof TableIndexSchema>;
export type Table = z.infer<typeof TableSchema>;

/** Two names SQLite cannot tell apart, nor most tools: they differ only in upper and lower case. */
const isSameName = (left: string, right: string): boolean =>
  left.toLowerCase() === right.toLowerCase();

/** Every message tableIssues can report, by key, so a client can map it to its own wording. */
export const TABLE_ISSUES = {
  databaseMissing: "Table names a database that does not exist",
  documentDatabase:
    "Tables belong to a relational database; collection, key-value and vector databases hold no tables",
  nameTaken: "The database already has a table with this name",
  columnDuplicate: "Column names must be unique in a table",
  columnIdDuplicate: "Column IDs must be unique in a table",
  keyNullable: "A primary-key column cannot be nullable",
  keyMissing: "A table needs a primary key of at least one column",
  foreignColumnMissing: "Foreign key names a column the table does not have",
  targetMissing: "Foreign key names a table that does not exist",
  partialKey:
    "A foreign key must point at the whole primary key of its target, in order",
  columnCount:
    "A foreign key needs as many columns as the target's primary key",
  typeMismatch:
    "A foreign-key column needs the type of the column it points at",
  logicalOnDelete:
    "A reference into another database is not enforced, so it has no onDelete",
  setNullNeedsNullable: "SetNull needs nullable foreign-key columns",
  indexColumnMissing: "Index names a column the table does not have",
  indexColumnDuplicate: "An index names the same column twice",
  indexDuplicate:
    "Another index has the same columns in the same order and the same uniqueness",
  indexNameTaken: "Index names must be unique in a table",
} as const;

type TableView = Pick<Table, "databaseId" | "name" | "columns">;
type SpecView = {
  databases?: Record<string, { engine?: DatabaseEngine; kind?: DatabaseKind }>;
  tables?: Record<string, TableView>;
  enums?: Record<string, Pick<EnumDefinition, "name" | "kind" | "members">>;
};

/** The primary-key column names of a table, in column order. */
export const primaryKeyOf = (table: Pick<Table, "columns">): string[] =>
  table.columns
    .filter((column) => column.primaryKey)
    .map((column) => column.name);

/** The primary-key column IDs of a table, in column order. */
export const primaryKeyIdsOf = (table: Pick<Table, "columns">): string[] =>
  table.columns
    .filter((column) => column.primaryKey)
    .map((column) => column.id);

/** The column with this ID, or undefined when the table has none. */
export const findColumn = (
  table: Pick<Table, "columns">,
  columnId: string,
): Column | undefined => table.columns.find((column) => column.id === columnId);

/** The name of the column with this ID; an ID the table does not have comes back unchanged, so a broken reference stays visible in the output. */
export const resolveColumnName = (
  table: Pick<Table, "columns">,
  columnId: string,
): string => findColumn(table, columnId)?.name ?? columnId;

/** The names of the columns with these IDs, in the order given. */
export const listColumnNames = (
  table: Pick<Table, "columns">,
  columnIds: readonly string[],
): string[] => columnIds.map((columnId) => resolveColumnName(table, columnId));

/** A foreign key into another database's table: kept in the model, never enforced by a database. */
export const isLogicalReference = (
  table: Pick<Table, "databaseId">,
  target: Pick<Table, "databaseId">,
): boolean => table.databaseId !== target.databaseId;

/** Cross-reference problems of one table against the specification, as [path, message] pairs. */
export function tableIssues(
  id: string,
  table: Table,
  spec: SpecView,
): [string[], string][] {
  const issues: [string[], string][] = [];
  const database = spec.databases?.[table.databaseId];
  if (!database) issues.push([["databaseId"], TABLE_ISSUES.databaseMissing]);
  else if (resolveKind(database) !== "relational")
    issues.push([["databaseId"], TABLE_ISSUES.documentDatabase]);

  const sameName = Object.entries(spec.tables ?? {}).some(
    ([otherId, other]) =>
      otherId !== id &&
      other.databaseId === table.databaseId &&
      isSameName(other.name, table.name),
  );
  if (sameName) issues.push([["name"], TABLE_ISSUES.nameTaken]);

  const byId = new Map<string, Column>();
  const names = new Set<string>();
  table.columns.forEach((column, index) => {
    if (names.has(column.name.toLowerCase()))
      issues.push([
        ["columns", String(index), "name"],
        TABLE_ISSUES.columnDuplicate,
      ]);
    names.add(column.name.toLowerCase());
    if (byId.has(column.id))
      issues.push([
        ["columns", String(index), "id"],
        TABLE_ISSUES.columnIdDuplicate,
      ]);
    byId.set(column.id, column);
    if (column.primaryKey && column.nullable)
      issues.push([
        ["columns", String(index), "nullable"],
        TABLE_ISSUES.keyNullable,
      ]);
    for (const [path, message] of collectEnumUseIssues(column, spec))
      issues.push([["columns", String(index), ...path], message]);
    const enumKind =
      column.enumId === undefined
        ? undefined
        : spec.enums?.[column.enumId]?.kind;
    if (
      enumKind !== undefined &&
      !listEnumColumnTypes(enumKind).includes(column.type)
    ) {
      issues.push([["columns", String(index), "type"], ENUM_ISSUES.columnType]);
    }
  });
  if (primaryKeyIdsOf(table).length === 0)
    issues.push([["columns"], TABLE_ISSUES.keyMissing]);

  table.foreignKeys.forEach((foreignKey, index) => {
    const at = (...rest: string[]) => ["foreignKeys", String(index), ...rest];
    foreignKey.columnIds.forEach((columnId, position) => {
      if (!byId.has(columnId))
        issues.push([
          at("columnIds", String(position)),
          TABLE_ISSUES.foreignColumnMissing,
        ]);
    });

    const target =
      foreignKey.targetTableId === id
        ? table
        : spec.tables?.[foreignKey.targetTableId];
    if (!target) {
      issues.push([at("targetTableId"), TABLE_ISSUES.targetMissing]);
      return;
    }
    const targetKey = primaryKeyIdsOf(target);
    if (foreignKey.targetColumnIds.join(",") !== targetKey.join(",")) {
      issues.push([at("targetColumnIds"), TABLE_ISSUES.partialKey]);
    } else if (foreignKey.columnIds.length !== targetKey.length) {
      issues.push([at("columnIds"), TABLE_ISSUES.columnCount]);
    } else {
      foreignKey.columnIds.forEach((columnId, position) => {
        const own = byId.get(columnId);
        const other = findColumn(target, targetKey[position]!);
        if (own && other && own.type !== other.type) {
          issues.push([
            at("columnIds", String(position)),
            TABLE_ISSUES.typeMismatch,
          ]);
        }
      });
    }

    if (
      isLogicalReference(table, target) &&
      foreignKey.onDelete !== undefined
    ) {
      issues.push([at("onDelete"), TABLE_ISSUES.logicalOnDelete]);
    }
    if (
      foreignKey.onDelete === "SetNull" &&
      foreignKey.columnIds.some((columnId) => !byId.get(columnId)?.nullable)
    ) {
      issues.push([at("onDelete"), TABLE_ISSUES.setNullNeedsNullable]);
    }
  });

  const shapes = new Set<string>();
  const indexNames = new Set<string>();
  (table.indexes ?? []).forEach((index, position) => {
    const at = (...rest: string[]) => ["indexes", String(position), ...rest];
    const seen = new Set<string>();
    index.columns.forEach((column, columnPosition) => {
      if (!byId.has(column.columnId))
        issues.push([
          at("columns", String(columnPosition), "columnId"),
          TABLE_ISSUES.indexColumnMissing,
        ]);
      if (seen.has(column.columnId))
        issues.push([
          at("columns", String(columnPosition), "columnId"),
          TABLE_ISSUES.indexColumnDuplicate,
        ]);
      seen.add(column.columnId);
    });
    const shape = JSON.stringify([
      index.unique,
      index.columns.map((column) => [
        column.columnId,
        column.direction ?? "asc",
      ]),
    ]);
    if (shapes.has(shape)) issues.push([at(), TABLE_ISSUES.indexDuplicate]);
    shapes.add(shape);
    if (index.name !== undefined) {
      if (indexNames.has(index.name.toLowerCase()))
        issues.push([at("name"), TABLE_ISSUES.indexNameTaken]);
      indexNames.add(index.name.toLowerCase());
    }
  });
  return issues;
}
