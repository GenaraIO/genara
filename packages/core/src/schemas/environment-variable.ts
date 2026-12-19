import { z } from "zod";
import { boundedSafeString, INVISIBLE_CONTROL_CHARS } from "../utils/sanitize-helper";

export const ENV_VALUE_MAX_LENGTH = 8192;

export const envKeySchema = boundedSafeString({
  injectionType: "identifier",
  max: 128,
  requiredCode: "ERR_ENV_VAR_KEY_REQUIRED",
  tooLongCode: "ERR_ENV_VAR_KEY_TOO_LONG",
  invalidCode: "ERR_ENV_VAR_KEY_INVALID",
});

// No trim, mirroring the backend: values are stored byte-for-byte.
export const envValueSchema = z
  .string()
  .max(ENV_VALUE_MAX_LENGTH, "ERR_ENV_VAR_VALUE_TOO_LONG")
  .refine((value) => !INVISIBLE_CONTROL_CHARS.test(value), "ERR_INVALID_INVISIBLE_CHARACTERS");

export const envKindSchema = z.enum(["plaintext", "secret", "file"], {
  error: "ERR_ENV_VAR_KIND_INVALID",
});

// A file name: a letter or digit, then letters, digits, dots, dashes or underscores, 1-100 characters; no slash, so no path.
export const envFileNameSchema = z
  .string()
  .min(1, "ERR_ENV_VAR_FILE_NAME_REQUIRED")
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/, "ERR_ENV_VAR_FILE_NAME_INVALID");

const variableBaseFields = {
  key: envKeySchema,
  // null = no project default, "" = a deliberately empty one.
  value: envValueSchema.nullable(),
  kind: envKindSchema,
  // A file variable only: the file name the deployment mounts it as.
  fileName: envFileNameSchema.optional(),
  masked: z.boolean(),
  appliesToFutureServices: z.boolean(),
  serviceIds: z.array(z.string().min(1)),
  overrides: z.record(z.string().min(1), envValueSchema),
};

export const createEnvironmentVariableSchema = z.object(variableBaseFields).strict();

export const updateEnvironmentVariableSchema = z
  .object(variableBaseFields)
  .partial()
  .strict();

export const importEnvironmentVariablesSchema = z
  .object({
    variables: z.array(createEnvironmentVariableSchema).min(1).max(500),
  })
  .strict();

export type CreateEnvironmentVariableRequest = z.infer<typeof createEnvironmentVariableSchema>;
export type UpdateEnvironmentVariableRequest = z.infer<typeof updateEnvironmentVariableSchema>;
export type ImportEnvironmentVariablesRequest = z.infer<typeof importEnvironmentVariablesSchema>;

// Loose for the reason given in project.ts.
export const environmentVariableResponseSchema = z.looseObject({
  id: z.string(),
  key: z.string(),
  value: z.string().nullable(),
  kind: envKindSchema,
  fileName: z.string().optional(),
  masked: z.boolean(),
  appliesToFutureServices: z.boolean(),
  serviceIds: z.array(z.string()),
  overrides: z.record(z.string(), z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const environmentVariableListResponseSchema = z.array(environmentVariableResponseSchema);

export const importEnvironmentVariablesResponseSchema = z.looseObject({
  created: z.number(),
  updated: z.number(),
  variables: environmentVariableListResponseSchema,
});
