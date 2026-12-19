import type { CollectionIndex, CollectionResponse, IndexKey, IndexKind } from "@core/schemas/collection";
import { flattenFields } from "./fields";

export type IndexSource = "builtin" | "field" | "own";
export type IndexRow = { name: string; keys: IndexKey[]; kind: IndexKind | "builtin"; source: IndexSource; expireAfterSeconds?: number };

const SECONDS_PER_DAY = 86_400;

/** MongoDB's own default name: `ownerId_1_updatedAt_-1`, or `title_text` for a text index. */
export function defaultIndexName(keys: IndexKey[], kind: IndexKind): string {
  if (kind === "text") return keys.map((key) => `${key.field}_text`).join("_");
  return keys.map((key) => `${key.field}_${key.direction}`).join("_");
}

export const formatKeys = (keys: IndexKey[]): string => keys.map((key) => `${key.field} ${key.direction === 1 ? "↑" : "↓"}`).join(" · ");

export const daysToSeconds = (days: number): number => Math.round(days * SECONDS_PER_DAY);
export const secondsToDays = (seconds: number): number => Math.round((seconds / SECONDS_PER_DAY) * 10) / 10;

/** The built-in `_id` index, one unique index per field marked unique, then the collection's own. */
export function indexRows(collection: Pick<CollectionResponse, "fields" | "indexes">): IndexRow[] {
  const fromFields = flattenFields(collection.fields)
    .filter((row) => row.field.unique)
    .map((row): IndexRow => {
      const keys: IndexKey[] = [{ field: row.path.join("."), direction: 1 }];
      return { name: defaultIndexName(keys, "unique"), keys, kind: "unique", source: "field" };
    });
  const own = collection.indexes.map((index): IndexRow => ({ ...index, source: "own" }));
  return [{ name: "_id_", keys: [{ field: "_id", direction: 1 }], kind: "builtin", source: "builtin" }, ...fromFields, ...own];
}

/** Paths of reference fields that no index starts with: each lookup by them scans the collection. */
export function unindexedReferences(collection: Pick<CollectionResponse, "fields" | "indexes">): string[] {
  const leading = new Set(indexRows(collection).map((row) => row.keys[0]?.field));
  return flattenFields(collection.fields)
    .filter((row) => row.field.reference && !leading.has(row.path.join(".")))
    .map((row) => row.path.join("."));
}

export function indexForReference(path: string): CollectionIndex {
  const keys: IndexKey[] = [{ field: path, direction: 1 }];
  return { name: defaultIndexName(keys, "normal"), keys, kind: "normal" };
}
