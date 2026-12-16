import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";
import {
  EnumValuesSchema,
  collectEnumUseIssues,
  type EnumDefinition,
  type EnumValue,
} from "./enum";
import {
  resolveKind,
  type DatabaseEngine,
  type DatabaseKind,
} from "./resource";

// BSON types a field can have; a generator maps each to its library (Mongoose: String, Number, Decimal128, …).
export const BSON_TYPES = [
  "string",
  "number",
  "decimal",
  "boolean",
  "date",
  "objectId",
  "uuid",
  "binary",
  "object",
  "array",
  "map",
] as const;
export const INDEX_KINDS = ["normal", "unique", "ttl", "text"] as const;

export type BsonType = (typeof BSON_TYPES)[number];
export type IndexKind = (typeof INDEX_KINDS)[number];

// A MongoDB field name: a letter or underscore first, then letters, digits, underscores; no "$" and no "." anywhere.
const fieldNamePattern = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
// A collection name: a lower-case letter first, then letters, digits and underscores, 64 characters at most.
const collectionNamePattern = /^[a-z][A-Za-z0-9_]{0,63}$/;

export type FieldReference = { kind: "collection" | "table"; targetId: string };

/** A field of a document; `fields` holds the nested fields of an object or of a list of objects. */
export type CollectionField = {
  name: string;
  type: BsonType;
  items?: BsonType;
  optional?: boolean;
  enum?: string[];
  enumId?: string;
  enumValues?: EnumValue[];
  default?: string;
  unique?: boolean;
  max?: number;
  reference?: FieldReference;
  fields?: CollectionField[];
};

export const CollectionFieldSchema: z.ZodType<CollectionField> = z.lazy(() =>
  z.object({
    name: z
      .string()
      .regex(
        fieldNamePattern,
        "Field name must be a letter or underscore, then letters, digits or underscores",
      ),
    type: z.enum(BSON_TYPES),
    items: z.enum(BSON_TYPES).optional(),
    optional: z.boolean().optional(),
    enum: z.array(z.string().min(1).max(200)).max(100).optional(),
    enumId: z.string().regex(idPattern).optional(),
    enumValues: EnumValuesSchema.optional(),
    default: z.string().max(200).optional(),
    unique: z.boolean().optional(),
    max: z.number().int().positive().optional(),
    reference: z
      .object({
        kind: z.enum(["collection", "table"]),
        targetId: z.string().regex(idPattern),
      })
      .optional(),
    fields: z.array(CollectionFieldSchema).max(200).optional(),
  }),
);

export const IndexKeySchema: z.ZodObject<{
  field: z.ZodString;
  direction: z.ZodUnion<[z.ZodLiteral<1>, z.ZodLiteral<-1>]>;
}> = z.object({
  field: z.string().min(1).max(300),
  direction: z.union([z.literal(1), z.literal(-1)]),
});

export const CollectionIndexSchema: z.ZodObject<{
  name: z.ZodString;
  keys: z.ZodArray<typeof IndexKeySchema>;
  kind: z.ZodEnum<{
    normal: "normal";
    unique: "unique";
    ttl: "ttl";
    text: "text";
  }>;
  expireAfterSeconds: z.ZodOptional<z.ZodNumber>;
  partial: z.ZodOptional<z.ZodBoolean>;
}> = z.object({
  name: z.string().min(1).max(127),
  keys: z
    .array(IndexKeySchema)
    .min(1, "An index needs at least one field")
    .max(32),
  kind: z.enum(INDEX_KINDS),
  expireAfterSeconds: z.number().int().positive().optional(),
  partial: z.boolean().optional(),
});

/** A collection of one document database. Which services use it is drawn in workflows, like tables. */
export const CollectionSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  databaseId: z.ZodString;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  dataTypeId: z.ZodOptional<z.ZodString>;
  timestamps: z.ZodBoolean;
  fields: z.ZodArray<typeof CollectionFieldSchema>;
  indexes: z.ZodArray<typeof CollectionIndexSchema>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  databaseId: z.string().regex(idPattern, "Invalid Database ID format"),
  name: z
    .string()
    .trim()
    .regex(
      collectionNamePattern,
      "Collection name must be a lower-case letter, then letters, digits or underscores",
    ),
  description: descriptionType,
  dataTypeId: z.string().regex(idPattern).optional(),
  timestamps: z.boolean(),
  fields: z.array(CollectionFieldSchema).max(200),
  indexes: z.array(CollectionIndexSchema).max(64),
});

export type IndexKey = z.infer<typeof IndexKeySchema>;
export type CollectionIndex = z.infer<typeof CollectionIndexSchema>;
export type Collection = z.infer<typeof CollectionSchema>;

/** Every message collectionIssues can report, by key, so a client can map it to its own wording. */
export const COLLECTION_ISSUES = {
  databaseMissing: "Collection names a database that does not exist",
  notDocumentDatabase: "Collections belong to a collection database",
  nameTaken: "The database already has a collection with this name",
  fieldDuplicate: "Field names must be unique on each level",
  fieldReserved: "_id and __v are managed by MongoDB and Mongoose",
  fieldsWithoutObject: "Only an object or a list of objects has nested fields",
  referenceMissing: "Reference names a collection or table that does not exist",
  referenceType:
    "A reference into a collection is an ObjectId, one into a table a string or uuid",
  indexFieldMissing: "Index names a field the collection does not have",
  indexNameTaken: "Index names must be unique in a collection",
  ttlIndex: "A TTL index needs exactly one date field and a lifetime",
  enumType:
    "An enum field is a string for a string enum and a number for a number enum",
  enumTwice:
    "A field names an enum by enumId or lists plain enum values, not both",
  textIndexTwice: "A collection has at most one text index",
} as const;

type CollectionView = Pick<Collection, "databaseId" | "name">;
type SpecView = {
  databases?: Record<string, { engine?: DatabaseEngine; kind?: DatabaseKind }>;
  collections?: Record<string, CollectionView>;
  tables?: Record<string, unknown>;
  enums?: Record<string, Pick<EnumDefinition, "name" | "kind" | "members">>;
};
type Issue = [string[], string];

const RESERVED = new Set(["_id", "__v"]);
const TIMESTAMP_FIELDS = ["createdAt", "updatedAt"];

const hasChildren = (field: CollectionField): boolean =>
  field.type === "object" ||
  (field.type === "array" && field.items === "object");
const valueType = (field: CollectionField): BsonType =>
  field.type === "array" ? (field.items ?? "string") : field.type;

/** Every field path with its field: "items", "items.kind", … */
export function fieldPaths(
  fields: CollectionField[],
  parent = "",
): Map<string, CollectionField> {
  const paths = new Map<string, CollectionField>();
  for (const field of fields) {
    const path = parent ? `${parent}.${field.name}` : field.name;
    paths.set(path, field);
    for (const [child, nested] of fieldPaths(field.fields ?? [], path))
      paths.set(child, nested);
  }
  return paths;
}

function referenceIssue(field: CollectionField, spec: SpecView): string | null {
  const reference = field.reference!;
  const pool = reference.kind === "collection" ? spec.collections : spec.tables;
  if (!pool || !(reference.targetId in pool))
    return COLLECTION_ISSUES.referenceMissing;
  const type = valueType(field);
  const fits =
    reference.kind === "collection"
      ? type === "objectId"
      : type === "string" || type === "uuid";
  return fits ? null : COLLECTION_ISSUES.referenceType;
}

function fieldIssues(
  fields: CollectionField[],
  path: string[],
  spec: SpecView,
  top: boolean,
): Issue[] {
  const issues: Issue[] = [];
  const seen = new Set<string>();
  fields.forEach((field, index) => {
    const at = [...path, String(index)];
    if (seen.has(field.name))
      issues.push([[...at, "name"], COLLECTION_ISSUES.fieldDuplicate]);
    seen.add(field.name);
    if (top && RESERVED.has(field.name))
      issues.push([[...at, "name"], COLLECTION_ISSUES.fieldReserved]);
    if (field.fields?.length && !hasChildren(field))
      issues.push([[...at, "fields"], COLLECTION_ISSUES.fieldsWithoutObject]);
    if (field.reference) {
      const issue = referenceIssue(field, spec);
      if (issue) issues.push([[...at, "reference"], issue]);
    }
    for (const [rest, message] of collectEnumUseIssues(field, spec))
      issues.push([[...at, ...rest], message]);
    if (field.enumId !== undefined && field.enum !== undefined)
      issues.push([[...at, "enum"], COLLECTION_ISSUES.enumTwice]);
    const enumKind =
      field.enumId === undefined ? undefined : spec.enums?.[field.enumId]?.kind;
    // a string enum fits "string", a number enum fits "number"; a list checks its item type
    if (enumKind !== undefined && valueType(field) !== enumKind)
      issues.push([[...at, "enumId"], COLLECTION_ISSUES.enumType]);
    issues.push(
      ...fieldIssues(field.fields ?? [], [...at, "fields"], spec, false),
    );
  });
  return issues;
}

function indexIssues(collection: Collection): Issue[] {
  const issues: Issue[] = [];
  const paths = fieldPaths(collection.fields);
  const known = new Set([
    "_id",
    ...paths.keys(),
    ...(collection.timestamps ? TIMESTAMP_FIELDS : []),
  ]);
  const names = new Set<string>();
  let textIndexes = 0;
  collection.indexes.forEach((index, position) => {
    const at = ["indexes", String(position)];
    if (names.has(index.name))
      issues.push([[...at, "name"], COLLECTION_ISSUES.indexNameTaken]);
    names.add(index.name);
    index.keys.forEach((key, keyIndex) => {
      if (!known.has(key.field))
        issues.push([
          [...at, "keys", String(keyIndex), "field"],
          COLLECTION_ISSUES.indexFieldMissing,
        ]);
    });
    if (index.kind === "text") textIndexes += 1;
    if (index.kind === "ttl") {
      const field = index.keys[0]?.field ?? "";
      const isDate =
        paths.get(field)?.type === "date" ||
        (collection.timestamps && TIMESTAMP_FIELDS.includes(field));
      if (
        index.keys.length !== 1 ||
        !isDate ||
        index.expireAfterSeconds === undefined
      )
        issues.push([at, COLLECTION_ISSUES.ttlIndex]);
    }
  });
  if (textIndexes > 1)
    issues.push([["indexes"], COLLECTION_ISSUES.textIndexTwice]);
  return issues;
}

/** Cross-reference problems of one collection against the specification, as [path, message] pairs. */
export function collectionIssues(
  id: string,
  collection: Collection,
  spec: SpecView,
): Issue[] {
  const issues: Issue[] = [];
  const database = spec.databases?.[collection.databaseId];
  if (!database)
    issues.push([["databaseId"], COLLECTION_ISSUES.databaseMissing]);
  else if (resolveKind(database) !== "collection")
    issues.push([["databaseId"], COLLECTION_ISSUES.notDocumentDatabase]);

  const sameName = Object.entries(spec.collections ?? {}).some(
    ([otherId, other]) =>
      otherId !== id &&
      other.databaseId === collection.databaseId &&
      other.name === collection.name,
  );
  if (sameName) issues.push([["name"], COLLECTION_ISSUES.nameTaken]);

  issues.push(...fieldIssues(collection.fields, ["fields"], spec, true));
  issues.push(...indexIssues(collection));
  return issues;
}
