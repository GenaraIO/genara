import { translate } from "@/i18n";
import type { BsonType, CollectionBody, CollectionField, FieldReference } from "@core/schemas/collection";
import type { DataTypeResponse, DataTypeResponseField } from "@core/schemas/data-type";

type Named = { id: string; name: string; databaseId: string };
type StoredCollection = Named & { dataTypeId?: string | null };

export type MappingContext = { dataTypes: DataTypeResponse[]; collections: StoredCollection[]; tables: Named[]; toTableName: (typeName: string) => string };
export type StorageChoice = "embed" | "reference";

export type FieldMapping = {
  source: DataTypeResponseField;
  field: CollectionField | null;
  note: string;
  choice?: { value: StorageChoice; target: string };
};

const MAX_EMBED_DEPTH = 2;
const TIMESTAMP_FIELDS = new Set(["createdAt", "updatedAt"]);

const PREDEFINED_TO_BSON: Record<string, BsonType> = {
  string: "string",
  email: "string",
  integer: "number",
  number: "number",
  double: "number",
  bigint: "number",
  money: "decimal",
  boolean: "boolean",
  date: "date",
  datetime: "date",
  uuid: "uuid",
  unknown: "object",
};

const bsonOf = (type: string): BsonType => PREDEFINED_TO_BSON[type.toLowerCase()] ?? "string";

/** Where a data type is already stored: a collection made from it, else a table named after it. */
export function storedTarget(typeName: string, context: MappingContext): (FieldReference & { label: string }) | undefined {
  const dataType = context.dataTypes.find((entry) => entry.name === typeName);
  const collection = context.collections.find((entry) => dataType && entry.dataTypeId === dataType.id);
  if (collection) return { kind: "collection", targetId: collection.id, label: collection.name };
  const table = context.tables.find((entry) => context.toTableName(entry.name) === context.toTableName(typeName));
  return table && { kind: "table", targetId: table.id, label: table.name };
}

function embeddedFields(typeName: string, context: MappingContext, depth: number): CollectionField[] {
  const dataType = context.dataTypes.find((entry) => entry.name === typeName);
  if (!dataType || depth > MAX_EMBED_DEPTH) return [];
  return dataType.fields.filter((field) => field.name !== "id").map((field) => nestedField(field, context, depth + 1));
}

function referenceField(source: DataTypeResponseField, reference: FieldReference): CollectionField {
  const type: BsonType = reference.kind === "collection" ? "objectId" : "string";
  const name = `${source.name}Id${source.isArray ? "s" : ""}`;
  const base = { name, optional: !source.isRequired || undefined, reference: { kind: reference.kind, targetId: reference.targetId } };
  return source.isArray ? { ...base, type: "array", items: type } : { ...base, type };
}

function embedField(source: DataTypeResponseField, context: MappingContext, depth: number): CollectionField {
  const fields = embeddedFields(source.type, context, depth);
  const base = { name: source.name, optional: !source.isRequired || undefined, fields };
  return source.isArray ? { ...base, type: "array", items: "object" } : { ...base, type: "object" };
}

function nestedField(source: DataTypeResponseField, context: MappingContext, depth: number): CollectionField {
  if (!source.isReference) return scalarField(source);
  const stored = storedTarget(source.type, context);
  return stored ? referenceField(source, stored) : embedField(source, context, depth);
}

function scalarField(source: DataTypeResponseField): CollectionField {
  const type = bsonOf(source.type);
  const optional = !source.isRequired || undefined;
  return source.isArray ? { name: source.name, type: "array", items: type, optional } : { name: source.name, type, optional };
}

function mapReference(source: DataTypeResponseField, context: MappingContext, choice: StorageChoice | undefined): FieldMapping {
  const stored = storedTarget(source.type, context);
  if (!stored) return { source, field: embedField(source, context, 1), note: translate("collection", "mapping.notStored", { type: source.type }) };
  const value = choice ?? "reference";
  const field = value === "reference" ? referenceField(source, stored) : embedField(source, context, 1);
  return { source, field, note: "", choice: { value, target: stored.label } };
}

/** Each field of the data type next to the document field it becomes; id and timestamps are taken over by MongoDB. */
export function mapDataType(dataType: DataTypeResponse, context: MappingContext, choices: Record<string, StorageChoice>): FieldMapping[] {
  return dataType.fields.map((source) => {
    if (source.name === "id") return { source, field: null, note: translate("collection", "mapping.id") };
    if (TIMESTAMP_FIELDS.has(source.name)) return { source, field: null, note: translate("collection", "mapping.timestamps") };
    if (source.isReference) return mapReference(source, context, choices[source.name]);
    return { source, field: scalarField(source), note: "" };
  });
}

export function collectionFromMapping(name: string, dataType: DataTypeResponse, mappings: FieldMapping[]): CollectionBody {
  return {
    name,
    description: dataType.description ?? null,
    dataTypeId: dataType.id,
    timestamps: dataType.fields.some((field) => TIMESTAMP_FIELDS.has(field.name)),
    fields: mappings.flatMap((mapping) => (mapping.field ? [mapping.field] : [])),
    indexes: [],
  };
}

/** A plural, lower-camel collection name not taken in the database: Feed → feeds, Category → categories. */
export function suggestedCollectionName(typeName: string, takenNames: string[]): string {
  const lower = typeName.charAt(0).toLowerCase() + typeName.slice(1);
  // A consonant before a final "y" turns it into "ies"; anything else just gets an "s".
  const base = /[^aeiou]y$/.test(lower) ? `${lower.slice(0, -1)}ies` : lower.endsWith("s") ? lower : `${lower}s`;
  const taken = new Set(takenNames);
  let name = base;
  for (let n = 2; taken.has(name); n++) name = `${base}${n}`;
  return name;
}

/** Data types that neither a collection nor a table holds yet. */
export function unstoredDataTypes(context: MappingContext): DataTypeResponse[] {
  return context.dataTypes.filter((dataType) => !storedTarget(dataType.name, context));
}
