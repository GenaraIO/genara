import { z } from "zod";
import { idPattern, namePattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const ENUM_KINDS = ["string", "number"] as const;

export type EnumKind = (typeof ENUM_KINDS)[number];

// The stored value is a member's identity; renaming the member never touches stored rows.
export const EnumValueSchema: z.ZodUnion<readonly [z.ZodString, z.ZodNumber]> =
  z.union([
    z
      .string()
      .min(1, "Value is required")
      .max(100, "Value must be less than 100 characters"),
    z
      .number()
      .int("Value must be a whole number")
      .min(Number.MIN_SAFE_INTEGER)
      .max(Number.MAX_SAFE_INTEGER),
  ]);

export const EnumValuesSchema: z.ZodArray<typeof EnumValueSchema> = z
  .array(EnumValueSchema)
  .min(1)
  .max(200);

export const EnumMemberSchema: z.ZodObject<{
  name: z.ZodString;
  value: typeof EnumValueSchema;
  description: z.ZodOptional<z.ZodString>;
}> = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .regex(namePattern, "Name contains invalid characters"),
  value: EnumValueSchema,
  description: descriptionType,
});

/** A named set of constants of the modelled system; tables and data types reference it instead of copying the values. */
export const EnumSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  kind: z.ZodEnum<{ [K in EnumKind]: K }>;
  members: z.ZodArray<typeof EnumMemberSchema>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .trim()
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
  kind: z.enum(ENUM_KINDS),
  members: z
    .array(EnumMemberSchema)
    .min(1, "An enum needs at least one member")
    .max(200),
});

export type EnumMember = z.infer<typeof EnumMemberSchema>;
export type EnumDefinition = z.infer<typeof EnumSchema>;
export type EnumValue = z.infer<typeof EnumValueSchema>;

/** Every message the enum checks can report, by key, so a client can map it to its own wording. */
export const ENUM_ISSUES = {
  nameTaken: "Another enum has this name",
  memberNameTaken: "Member names must be unique in an enum",
  memberValueTaken: "Member values must be unique in an enum",
  valueKind:
    "A member value must be text in a string enum and a whole number in a number enum",
  enumMissing: "References an enum that does not exist",
  valuesWithoutEnum: "enumValues needs an enumId",
  valueNotMember: "enumValues names a value the enum does not have",
  valueTaken: "enumValues names a value twice",
  columnType:
    "An enum column is text for a string enum and integer or bigint for a number enum",
  fieldType:
    "An enum field is STRING for a string enum and INTEGER for a number enum",
} as const;

/** What a column or field says about an enum. */
export type EnumUse = { enumId?: string; enumValues?: EnumValue[] };

type EnumView = Pick<EnumDefinition, "name" | "kind" | "members">;
type SpecView = {
  enums?: Record<string, EnumView>;
  dataTypes?: Record<string, { name: string; isPredefined?: boolean }>;
};

/** The column types that can hold the values of an enum kind. */
export const listEnumColumnTypes = (kind: EnumKind): readonly string[] =>
  kind === "string" ? ["text"] : ["integer", "bigint"];

/** The predefined data types that can hold the values of an enum kind. */
export const listEnumFieldTypes = (kind: EnumKind): readonly string[] =>
  kind === "string" ? ["STRING"] : ["INTEGER"];

/** Problems inside one enum and against the other enums, as [path, message] pairs. */
export function collectEnumIssues(
  id: string,
  definition: EnumView,
  spec: SpecView,
): [string[], string][] {
  const issues: [string[], string][] = [];
  const sameName = Object.entries(spec.enums ?? {}).some(
    ([otherId, other]) => otherId !== id && other.name === definition.name,
  );
  if (sameName) issues.push([["name"], ENUM_ISSUES.nameTaken]);

  const names = new Set<string>();
  const values = new Set<EnumValue>();
  definition.members.forEach((member, index) => {
    const at = (key: string) => ["members", String(index), key];
    if (names.has(member.name))
      issues.push([at("name"), ENUM_ISSUES.memberNameTaken]);
    names.add(member.name);
    if (
      typeof member.value !==
      (definition.kind === "string" ? "string" : "number")
    ) {
      issues.push([at("value"), ENUM_ISSUES.valueKind]);
    } else if (values.has(member.value)) {
      issues.push([at("value"), ENUM_ISSUES.memberValueTaken]);
    }
    values.add(member.value);
  });
  return issues;
}

/** Problems of a column or field that references an enum, as [path, message] pairs relative to it. */
export function collectEnumUseIssues(
  use: EnumUse,
  spec: SpecView,
): [string[], string][] {
  if (use.enumId === undefined) {
    return use.enumValues === undefined
      ? []
      : [[["enumValues"], ENUM_ISSUES.valuesWithoutEnum]];
  }
  const target = spec.enums?.[use.enumId];
  if (!target) return [[["enumId"], ENUM_ISSUES.enumMissing]];

  const issues: [string[], string][] = [];
  const known = new Set<EnumValue>(
    target.members.map((member) => member.value),
  );
  const seen = new Set<EnumValue>();
  (use.enumValues ?? []).forEach((value, index) => {
    const at = ["enumValues", String(index)];
    if (!known.has(value)) issues.push([at, ENUM_ISSUES.valueNotMember]);
    else if (seen.has(value)) issues.push([at, ENUM_ISSUES.valueTaken]);
    seen.add(value);
  });
  return issues;
}

/** Like collectEnumUseIssues, plus the field's data type against the enum kind; the type is a predefined name or the id of a predefined data type. */
export function collectEnumFieldIssues(
  field: EnumUse & { dataTypeId: string },
  spec: SpecView,
): [string[], string][] {
  const issues = collectEnumUseIssues(field, spec);
  const kind =
    field.enumId === undefined ? undefined : spec.enums?.[field.enumId]?.kind;
  if (kind === undefined) return issues;
  const dataType = spec.dataTypes?.[field.dataTypeId];
  const typeName = dataType?.isPredefined ? dataType.name : field.dataTypeId;
  if (!listEnumFieldTypes(kind).includes(typeName.toUpperCase()))
    issues.push([["dataTypeId"], ENUM_ISSUES.fieldType]);
  return issues;
}
