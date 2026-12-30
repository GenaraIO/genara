import { z } from "zod";
import { safeStringSchema } from "../utils/sanitize-helper";
import { isValidTypeScriptIdentifier } from "../utils/typeScriptIdentifier";
import { descriptionSchema, nameSchema } from "./common";
import { enumValueSchema, type EnumValue } from "./enum";
import { FieldConstraintsSchema, type FieldConstraints } from "@genara-io/model";

// The spec's own check, reported as one code: its messages are prose, the form shows codes.
export const fieldConstraintsSchema = z.custom<FieldConstraints>(
  (value) => FieldConstraintsSchema.safeParse(value).success,
  "ERR_FIELD_CONSTRAINTS_INVALID",
);

// Reverse-DNS, as the plugin catalog hands it out.
export const pluginIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    // A namespace path of lowercase segments joined by "/", or a pin: a uuid, a slash and the plugin name.
    /^(?:[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z][a-z0-9-]*)$/,
    "ERR_DATA_TYPE_DECLARATION_STYLE_PLUGIN_INVALID",
  );

// strict: a round-tripped response (with `isReference`) fails loudly instead of silently losing the flag.
export const dataTypeFieldSchema = z.strictObject({
  // Becomes a property in generated code and a spec record key — no space, dash or dot.
  name: safeStringSchema("identifier", "ERR_FIELD_NAME_INVALID_IDENTIFIER")
    .min(1, "ERR_FIELD_NAME_REQUIRED")
    .max(100, "ERR_FIELD_NAME_TOO_LONG"),
  // Predefined type name or DataType id; existence is checked in the form, not here.
  type: z
    .string()
    .trim()
    .min(1, "ERR_FIELD_TYPE_REQUIRED")
    .max(100, "ERR_FIELD_TYPE_TOO_LONG"),
  isRequired: z.boolean(),
  // Absent leaves the stored one alone; the form always sends it.
  isNullable: z.boolean().optional(),
  isArray: z.boolean(),
  // The backend cannot tell a plugin's vocabulary type from a project data type on its own.
  isPredefined: z.boolean().optional(),
  // Absent for our own predefined types.
  typePlugin: pluginIdSchema.optional(),
  description: descriptionSchema(),
  // Null clears the stored constraints; absent leaves them as they are.
  constraints: fieldConstraintsSchema.nullable().optional(),
  // Absent keeps what is stored, null clears it, as on the platform; the form only hands on what it loaded.
  enumId: z.string().max(100).nullable().optional(),
  enumValues: z.array(enumValueSchema).max(200).nullable().optional(),
  // Null detaches the rule set; absent leaves it as it is. project-service checks it exists and fits the type.
  ruleSetId: z.string().trim().min(1).max(100).nullable().optional(),
});

// Membership against the project's plugins is checked by the backend.
export const declarationStyleSchema = z
  .string()
  .trim()
  .min(1, "ERR_CLIENT_DECLARATION_STYLE_REQUIRED")
  .max(50, "ERR_DATA_TYPE_DECLARATION_STYLE_TOO_LONG");

// The style plus where it comes from; the bare id cannot say which plugin is meant.
export const declarationSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("builtin"), style: declarationStyleSchema }).strict(),
  z
    .object({
      kind: z.literal("plugin"),
      style: declarationStyleSchema,
      pluginId: pluginIdSchema,
    })
    .strict(),
]);

export type DeclarationRef = z.infer<typeof declarationSchema>;

// Mirrors the backend `refineUniqueFieldNames`.
const refineUniqueFieldNames = (
  fields: { name: string }[] | undefined,
  ctx: z.RefinementCtx,
) => {
  if (!fields) return;

  const seen = new Set<string>();
  fields.forEach((field, index) => {
    const name = field.name.trim();
    if (seen.has(name)) {
      ctx.addIssue({
        code: "custom",
        message: "ERR_FIELD_NAME_DUPLICATE",
        path: ["fields", index, "name"],
      });
      return;
    }
    seen.add(name);
  });
};

export const createDataTypeSchema = z
  .object({
    // Narrower than nameSchema on purpose: the backend demands a plain identifier for this name only.
    name: nameSchema(100, "ERR_DATA_TYPE_NAME_REQUIRED", "ERR_DATA_TYPE_NAME_TOO_LONG").refine(
      isValidTypeScriptIdentifier,
      "ERR_DATA_TYPE_NAME_INVALID_IDENTIFIER",
    ),
    description: descriptionSchema(),
    // Legacy, for callers without the plugin catalog; `declaration` wins.
    declarationStyle: declarationStyleSchema.optional(),
    declaration: declarationSchema.optional(),
    // The bases in priority order; an empty list removes every base. project-service checks existence and cycles.
    baseTypeIds: z.array(z.string().min(1).max(100)).max(20, "ERR_DATA_TYPE_BASES_INVALID").optional(),
    fields: z.array(dataTypeFieldSchema).optional(),
  })
  .strict();

export const createDataTypeRequestSchema = createDataTypeSchema.superRefine((value, ctx) =>
  refineUniqueFieldNames(value.fields, ctx),
);

export const updateDataTypeSchema = createDataTypeSchema
  .partial()
  .superRefine((value, ctx) => refineUniqueFieldNames(value.fields, ctx));

export type DataTypeField = z.infer<typeof dataTypeFieldSchema>;
export type CreateDataTypeRequest = z.infer<typeof createDataTypeSchema>;
export type UpdateDataTypeRequest = z.infer<typeof updateDataTypeSchema>;

export type DataTypeResponseField = {
  name: string;
  type: string;
  isRequired: boolean;
  isNullable?: boolean;
  isArray: boolean;
  isReference?: boolean;
  typePlugin?: string | null;
  description?: string | null;
  constraints?: FieldConstraints | null;
  enumId?: string | null;
  enumValues?: EnumValue[] | null;
  ruleSetId?: string | null;
};

export type DataTypeResponse = {
  id: string;
  projectId: string;
  name: string;
  description?: string | null;
  declarationStyle?: string | null;
  declarationStylePlugin?: string | null;
  // Highest priority first; absent from a project-service before bases were stored.
  baseTypeIds?: string[];
  fields: DataTypeResponseField[];
  createdAt: string;
  updatedAt: string;
};

export type FieldResponse = {
  id: string;
  projectId: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isPredefinedDataType: boolean;
  name: string;
  description: string | null;
  isRequired: boolean;
  isNullable?: boolean;
  isArray: boolean;
  createdAt: string;
  updatedAt: string;
};

// Loose for the reason given in project.ts.
export const dataTypeResponseFieldSchema = z.looseObject({
  name: z.string(),
  type: z.string(),
  isRequired: z.boolean(),
  isNullable: z.boolean().optional(),
  isArray: z.boolean(),
  isReference: z.boolean().optional(),
  typePlugin: z.string().nullish(),
  description: z.string().nullish(),
  constraints: fieldConstraintsSchema.nullish(),
  enumId: z.string().nullish(),
  enumValues: z.array(enumValueSchema).nullish(),
  ruleSetId: z.string().nullish(),
});

export const dataTypeResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  declarationStyle: z.string().nullish(),
  declarationStylePlugin: z.string().nullish(),
  baseTypeIds: z.array(z.string()).optional(),
  fields: z.array(dataTypeResponseFieldSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const dataTypeListResponseSchema = z.array(dataTypeResponseSchema);

// Which services and types use each data type of the project.
export const dataTypeReferencesResponseSchema = z.array(z.object({ dataTypeId: z.string(), usedBy: z.array(z.string()) }));
