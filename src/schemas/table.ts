import { z } from "zod";
import { COLUMN_TYPES, FOREIGN_KEY_ON_DELETE, INDEX_DIRECTIONS } from "@genara-io/sdk-spec";
import { enumValueSchema } from "./enum";

export const columnSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.enum(COLUMN_TYPES),
  nullable: z.boolean().optional(),
  listType: z.string().optional(),
  primaryKey: z.boolean().optional(),
  default: z.string().optional(),
  description: z.string().optional(),
  enumId: z.string().optional(),
  enumValues: z.array(enumValueSchema).optional(),
});

export const foreignKeySchema = z.object({
  columnIds: z.array(z.string()).min(1),
  targetTableId: z.string(),
  targetColumnIds: z.array(z.string()).min(1),
  onDelete: z.enum(FOREIGN_KEY_ON_DELETE).optional(),
});

export const indexSchema = z.object({
  name: z.string().optional(),
  unique: z.boolean(),
  columns: z.array(z.object({ columnId: z.string(), direction: z.enum(INDEX_DIRECTIONS).optional() })).min(1),
});

export const tableResponseSchema = z.object({
  id: z.string(),
  databaseId: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  columns: z.array(columnSchema),
  foreignKeys: z.array(foreignKeySchema),
  indexes: z.array(indexSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const designFixSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("set-type"), column: z.string(), type: z.enum(COLUMN_TYPES) }),
  z.object({ kind: z.literal("drop-column"), column: z.string() }),
  z.object({ kind: z.literal("set-reference"), column: z.string(), targetTableId: z.string(), targetTableName: z.string(), targetColumn: z.string() }),
  z.object({ kind: z.literal("create-reference-table"), column: z.string(), table: z.string(), keyType: z.enum(COLUMN_TYPES) }),
  z.object({ kind: z.literal("extract-list"), column: z.string(), table: z.string() }),
  z.object({ kind: z.literal("set-enum"), column: z.string(), enumId: z.string(), enumName: z.string() }),
]);

export const tableDesignHintSchema = z.object({
  kind: z.enum(["repeating-group", "copied-value", "unrelated-duplicate", "type-smell", "unlinked-enum"]),
  tableId: z.string(),
  tableName: z.string(),
  column: z.string(),
  params: z.record(z.string(), z.string()),
  fixes: z.array(designFixSchema),
});

/** A table as the editor holds it while typing, sent to be judged but never stored. */
export const tableDesignDraftSchema = z.object({
  id: z.string().optional(),
  name: z.string(),
  columns: z.array(columnSchema.pick({ id: true, name: true, type: true, primaryKey: true, listType: true, enumId: true })),
  foreignKeys: z.array(z.object({ columnIds: z.array(z.string()), targetTableId: z.string() })),
});

export const tableBodySchema = z.object({
  name: z.string(),
  description: z.string().nullable().optional(),
  columns: z.array(columnSchema).min(1),
  foreignKeys: z.array(foreignKeySchema),
  indexes: z.array(indexSchema).optional(),
});

export const createTableRequestSchema = tableBodySchema.extend({ databaseId: z.string() });

export type ColumnType = (typeof COLUMN_TYPES)[number];
export type OnDelete = (typeof FOREIGN_KEY_ON_DELETE)[number];
export type TableColumn = z.infer<typeof columnSchema>;
export type TableForeignKey = z.infer<typeof foreignKeySchema>;
export type TableIndex = z.infer<typeof indexSchema>;
export type TableResponse = z.infer<typeof tableResponseSchema>;
export type TableDesignHint = z.infer<typeof tableDesignHintSchema>;
export type TableDesignDraft = z.infer<typeof tableDesignDraftSchema>;
export type TableBody = z.infer<typeof tableBodySchema>;
export type CreateTableRequest = z.infer<typeof createTableRequestSchema>;
