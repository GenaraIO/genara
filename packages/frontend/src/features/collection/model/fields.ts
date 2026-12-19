import { translate, type ErrorCode } from "@/i18n";
import { FIELD_NAME_PATTERN, type BsonType, type CollectionField } from "@core/schemas/collection";

export type FieldRow = { path: string[]; depth: number; field: CollectionField };

export const MONGOOSE_TYPE: Record<BsonType, string> = {
  string: "String",
  number: "Number",
  decimal: "Decimal128",
  boolean: "Boolean",
  date: "Date",
  objectId: "ObjectId",
  uuid: "UUID",
  binary: "Buffer",
  get object() {
    return translate("collection", "type.embedded");
  },
  array: "[ … ]",
  map: "Map",
};

export const REFERENCE_TYPES: BsonType[] = ["objectId", "string", "uuid"];
const RESERVED = new Set(["_id", "__v"]);

/** True when the field holds nested fields: an embedded object or a list of them. */
export const hasChildren = (field: Pick<CollectionField, "type" | "items">): boolean =>
  field.type === "object" || (field.type === "array" && field.items === "object");

/** Every field of the tree in display order, each with its path and nesting depth. */
export function flattenFields(fields: CollectionField[], parent: string[] = [], depth = 0): FieldRow[] {
  return fields.flatMap((field) => {
    const row = { path: [...parent, field.name], depth, field };
    return hasChildren(field) ? [row, ...flattenFields(field.fields ?? [], row.path, depth + 1)] : [row];
  });
}

/** The type that holds the value: the item type of a list, else the field type. */
export const getValueType = (field: Pick<CollectionField, "type" | "items">): BsonType => (field.type === "array" ? (field.items ?? "string") : field.type);

export function typeLabel(field: CollectionField): string {
  if (field.type === "array") return `array<${field.items ?? "string"}>`;
  if (field.enum?.length || field.enumId) return `${field.type} · enum`;
  return field.type;
}

function updateSiblings(fields: CollectionField[], parent: string[], change: (siblings: CollectionField[]) => CollectionField[]): CollectionField[] {
  if (parent.length === 0) return change(fields);
  const [head, ...rest] = parent;
  return fields.map((field) => (field.name === head ? { ...field, fields: updateSiblings(field.fields ?? [], rest, change) } : field));
}

/** The fields one level below `parent`; the top level for an empty path. */
export function siblingsAt(fields: CollectionField[], parent: string[]): CollectionField[] {
  return parent.reduce<CollectionField[]>((level, name) => level.find((field) => field.name === name)?.fields ?? [], fields);
}

/** Adds `next` under `parent`, or replaces the sibling called `previousName` with it. */
export function putField(fields: CollectionField[], parent: string[], previousName: string | null, next: CollectionField): CollectionField[] {
  return updateSiblings(fields, parent, (siblings) =>
    previousName === null ? [...siblings, next] : siblings.map((sibling) => (sibling.name === previousName ? next : sibling)),
  );
}

export function removeField(fields: CollectionField[], path: string[]): CollectionField[] {
  const name = path.at(-1);
  return updateSiblings(fields, path.slice(0, -1), (siblings) => siblings.filter((sibling) => sibling.name !== name));
}

/** The settings that apply to the field's type, everything else dropped. */
export function cleanField(field: CollectionField): CollectionField {
  const isString = field.type === "string";
  const isArray = field.type === "array";
  const valueType = getValueType(field);
  const namesEnum = field.enumId !== undefined && (valueType === "string" || valueType === "number");
  return {
    name: field.name.trim(),
    type: field.type,
    ...(isArray ? { items: field.items ?? "string" } : {}),
    ...(field.optional ? { optional: true } : {}),
    ...(isString && !namesEnum && field.enum?.length ? { enum: field.enum } : {}),
    ...(namesEnum ? { enumId: field.enumId } : {}),
    ...(namesEnum && field.enumValues?.length ? { enumValues: field.enumValues } : {}),
    ...(field.default?.trim() && !hasChildren(field) ? { default: field.default.trim() } : {}),
    ...(field.unique && !hasChildren(field) && !isArray ? { unique: true } : {}),
    ...((isString || isArray) && field.max ? { max: field.max } : {}),
    ...(REFERENCE_TYPES.includes(field.type) && field.reference ? { reference: field.reference } : {}),
    ...(hasChildren(field) ? { fields: field.fields ?? [] } : {}),
  };
}

export function fieldIssue(name: string, siblings: CollectionField[], previousName: string | null): ErrorCode | null {
  const trimmed = name.trim();
  if (!FIELD_NAME_PATTERN.test(trimmed)) return "ERR_CLIENT_COLLECTION_FIELD_NAME_INVALID";
  if (RESERVED.has(trimmed)) return "ERR_CLIENT_COLLECTION_FIELD_RESERVED";
  if (siblings.some((sibling) => sibling.name === trimmed && sibling.name !== previousName)) return "ERR_CLIENT_COLLECTION_FIELD_DUPLICATE";
  return null;
}
