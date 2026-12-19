import type { ErrorCode } from "@/i18n";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { EnumBody, EnumKind, EnumResponse, EnumValue } from "@core/schemas/enum";
import type { BsonType, CollectionResponse } from "@core/schemas/collection";
import type { ColumnType, TableResponse } from "@core/schemas/table";
import { flattenFields } from "@/features/collection/model/fields";

/** The `tab` value that opens the enums on the data types page. */
export const ENUMS_TAB = "enums";

/** The search parameter that names the enum open in the editor. */
export const ENUM_PARAM = "enum";

export type EnumDraftMember = { key: string; name: string; value: string; description: string };
export type EnumDraft = {
  name: string;
  description: string;
  kind: EnumKind;
  members: EnumDraftMember[];
};

/** Where an enum is used; `ownerId` is the data type, `databaseId` the database of a table or collection. */
export type EnumUse = {
  kind: "column" | "field" | "collectionField";
  owner: string;
  name: string;
  ownerId?: string;
  databaseId?: string;
};

const TYPE_PREFIX = "enum:";
// A member or enum name as the specification allows it: letters, digits, spaces, dashes, underscores and dots.
const NAME_PATTERN = /^[a-zA-Z0-9\s\-_.]+$/;
// A whole number with an optional minus sign; a number enum stores nothing else.
const INTEGER_PATTERN = /^-?\d{1,15}$/;

let nextKey = 0;
export const buildMemberKey = (): string => `member-${++nextKey}`;

/** The column types that can hold the values of an enum kind. */
export const listEnumColumnTypes = (kind: EnumKind): ColumnType[] =>
  kind === "string" ? ["text"] : ["integer", "bigint"];

/** The BSON types that can hold the values of an enum kind. */
export const listEnumBsonTypes = (kind: EnumKind): BsonType[] =>
  kind === "string" ? ["string"] : ["number"];

/** The select value of a column that holds an enum, told apart from a plain column type. */
export const buildEnumTypeValue = (enumId: string): string => `${TYPE_PREFIX}${enumId}`;

/** The enum id inside a select value, or undefined for a plain column type. */
export const readEnumTypeValue = (value: string): string | undefined =>
  value.startsWith(TYPE_PREFIX) ? value.slice(TYPE_PREFIX.length) : undefined;

/** The members a column or field allows: its subset when it names one, else all of them. */
export function listEnumMembers(definition: Pick<EnumResponse, "members">, subset?: EnumValue[]) {
  if (!subset || subset.length === 0) return definition.members;
  return definition.members.filter((member) => subset.includes(member.value));
}

/** A new member with the next free whole number for a number enum, empty for a string enum. */
export function buildNextMember(kind: EnumKind, members: EnumDraftMember[]): EnumDraftMember {
  if (kind === "string") return { key: buildMemberKey(), name: "", value: "", description: "" };
  const numbers = members
    .map((member) => Number(member.value))
    .filter((value) => Number.isInteger(value));
  return {
    key: buildMemberKey(),
    name: "",
    value: String(numbers.length > 0 ? Math.max(...numbers) + 1 : 1),
    description: "",
  };
}

export function buildEnumDraft(definition?: EnumResponse): EnumDraft {
  if (!definition)
    return { name: "", description: "", kind: "string", members: [buildNextMember("string", [])] };
  return {
    name: definition.name,
    description: definition.description ?? "",
    kind: definition.kind,
    members: definition.members.map((member) => ({
      key: buildMemberKey(),
      name: member.name,
      value: String(member.value),
      description: member.description ?? "",
    })),
  };
}

/** The request body: number values become numbers, names and values lose surrounding spaces. */
export function buildEnumBody(draft: EnumDraft): EnumBody {
  return {
    name: draft.name.trim(),
    description: draft.description.trim() || null,
    kind: draft.kind,
    members: draft.members.map((member) => ({
      name: member.name.trim(),
      value: draft.kind === "number" ? Number(member.value.trim()) : member.value.trim(),
      ...(member.description.trim() ? { description: member.description.trim() } : {}),
    })),
  };
}

/** The rules the specification checks, as catalog codes, so the form shows what the server would refuse. */
export function collectEnumDraftIssues(draft: EnumDraft): ErrorCode[] {
  const issues = new Set<ErrorCode>();
  const name = draft.name.trim();
  if (!name) issues.add("ERR_CLIENT_ENUM_NAME_REQUIRED");
  else if (!NAME_PATTERN.test(name)) issues.add("ERR_CLIENT_ENUM_NAME_INVALID");
  if (draft.members.length === 0) issues.add("ERR_CLIENT_ENUM_MEMBERS_REQUIRED");

  const names = new Set<string>();
  const values = new Set<string>();
  for (const member of draft.members) {
    const memberName = member.name.trim();
    const value = member.value.trim();
    if (!memberName || !NAME_PATTERN.test(memberName))
      issues.add("ERR_CLIENT_ENUM_MEMBER_NAME_INVALID");
    else if (names.has(memberName)) issues.add("ERR_CLIENT_ENUM_MEMBER_NAME_DUPLICATE");
    names.add(memberName);
    const valid =
      draft.kind === "number"
        ? INTEGER_PATTERN.test(value)
        : value.length > 0 && value.length <= 100;
    if (!valid) issues.add("ERR_CLIENT_ENUM_VALUE_INVALID");
    else if (values.has(value)) issues.add("ERR_CLIENT_ENUM_VALUE_DUPLICATE");
    values.add(value);
  }
  return [...issues];
}

/** Every column, data type field and collection field that references an enum, each group sorted by owner name. */
export function collectEnumUses(
  enumId: string,
  tables: (Pick<TableResponse, "name" | "columns"> & { databaseId?: string })[],
  dataTypes: (Pick<DataTypeResponse, "name" | "fields"> & { id?: string })[],
  collections: (Pick<CollectionResponse, "name" | "fields"> & { databaseId?: string })[] = [],
): EnumUse[] {
  const columns = [...tables]
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((table) =>
      table.columns
        .filter((column) => column.enumId === enumId)
        .map((column): EnumUse => ({
          kind: "column",
          owner: table.name,
          name: column.name,
          ...(table.databaseId ? { databaseId: table.databaseId } : {}),
        })),
    );
  const fields = [...dataTypes]
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((dataType) =>
      dataType.fields
        .filter((field) => field.enumId === enumId)
        .map((field): EnumUse => ({
          kind: "field",
          owner: dataType.name,
          name: field.name,
          ...(dataType.id ? { ownerId: dataType.id } : {}),
        })),
    );
  const collectionFields = [...collections]
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((collection) =>
      flattenFields(collection.fields)
        .filter(({ field }) => field.enumId === enumId)
        .map(({ path }): EnumUse => ({
          kind: "collectionField",
          owner: collection.name,
          name: path.join("."),
          ...(collection.databaseId ? { databaseId: collection.databaseId } : {}),
        })),
    );
  return [...columns, ...fields, ...collectionFields];
}

type ColumnView = { name: string; type: ColumnType; enumId?: string; enumValues?: EnumValue[] };

/** Enum problems of a table's columns as catalog codes: an enum that is gone, a type the kind cannot be stored in, a value it lacks. */
export function collectEnumColumnIssues(
  columns: ColumnView[],
  enums: Pick<EnumResponse, "id" | "kind" | "members">[],
): ErrorCode[] {
  const issues = new Set<ErrorCode>();
  for (const column of columns) {
    if (column.enumId === undefined) continue;
    const target = enums.find((each) => each.id === column.enumId);
    if (!target) {
      issues.add("ERR_CLIENT_TABLE_ENUM_MISSING");
      continue;
    }
    if (!listEnumColumnTypes(target.kind).includes(column.type))
      issues.add("ERR_CLIENT_TABLE_ENUM_TYPE");
    if (
      (column.enumValues ?? []).some(
        (value) => !target.members.some((member) => member.value === value),
      )
    )
      issues.add("ERR_CLIENT_TABLE_ENUM_VALUE");
  }
  return [...issues];
}
