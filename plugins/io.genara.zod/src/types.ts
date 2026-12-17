import { defineDeclaration } from "@genara-io/plugin-sdk/declaration";

/** The one table. typeMappings and the reading direction both derive from it. */
export const ZOD_TYPES = {
  STRING: "z.string()",
  NUMBER: "z.number()",
  BOOLEAN: "z.boolean()",
  // JSON carries a date as RFC 3339 text; z.date() would refuse it, so the text is checked and turned into a Date.
  DATE: "z.iso.datetime({ offset: true }).transform((value) => new Date(value))",
  BIGINT: "z.bigint()",
  UNKNOWN: "z.unknown()",
  INTEGER: "z.number().int()",
  DOUBLE: "z.number()",
} as const;

export type SpecTypeId = keyof typeof ZOD_TYPES;

// Equal by value, as JSON Schema's uniqueItems has it: objects compare with sorted keys, dates as ISO text, a bigint by its digits.
const UNIQUE_ITEMS =
  "new Set(items.map((item) => JSON.stringify(item, (_key, value) => (typeof value === 'bigint' ? String(value) : value !== null && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value)))).size === items.length";

/** Field constraints as zod 4 checks; a format is its own top-level builder. zod has no unique-items builder, so a refine. */
export const ZOD_CONSTRAINTS = {
  minLength: { check: ".min({value})" },
  maxLength: { check: ".max({value})" },
  pattern: { check: ".regex({value})" },
  startsWith: { check: ".startsWith({value})" },
  endsWith: { check: ".endsWith({value})" },
  includes: { check: ".includes({value})" },
  "format:email": { type: "z.email()" },
  "format:uuid": { type: "z.uuid()" },
  "format:url": { type: "z.url()" },
  // An offset or Z is required, as RFC 3339 has it; zod's default rejects any offset but Z.
  "format:date-time": { type: "z.iso.datetime({ offset: true })" },
  "format:date": { type: "z.iso.date()" },
  "format:time": { type: "z.iso.time()" },
  "format:ipv4": { type: "z.ipv4()" },
  "format:ipv6": { type: "z.ipv6()" },
  "format:hostname": { type: "z.hostname()" },
  minimum: { check: ".gte({value})" },
  maximum: { check: ".lte({value})" },
  exclusiveMinimum: { check: ".gt({value})" },
  exclusiveMaximum: { check: ".lt({value})" },
  multipleOf: { check: ".multipleOf({value})" },
  minItems: { check: ".min({value})" },
  maxItems: { check: ".max({value})" },
  uniqueItems: { check: `.refine((items) => ${UNIQUE_ITEMS}, { error: 'Items must be unique' })` },
} as const;

export const ZOD_VERSION = "^4.4.3";

export const STYLE = "zod";

export const SELECTOR = "typescript+zod";

export const IMPORTS = ["import { z } from 'zod';"];

// Placeholders are checked by the compiler — hover a field for the ones it allows.
export const SHAPE = defineDeclaration({
  header: "export const {typeName}Schema = z.object({",
  footer: "});\n\nexport type {TypeName} = z.infer<typeof {typeName}Schema>;",
  fieldLine: "  {name}: {type},",
  emptyBody: "",
  arrayTemplate: "z.array({type})",
  optionalTemplate: "{type}.optional()",
  nullableTemplate: "{type}.nullable()",
  nullishTemplate: "{type}.nullish()",
  constraintTemplate: "{type}{checks}",
  constraintSeparator: "",
});
