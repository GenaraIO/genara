import { z } from "zod";
import {
  idPattern,
  namePattern,
  SAFE_SLUG_CHARS,
} from "./helpers/regex-validation-patterns";
import { pluginIdPattern } from "./plugin-reference";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export enum Predefined {
  DOUBLE = "DOUBLE",
  INTEGER = "INTEGER",
  BOOLEAN = "BOOLEAN",
  STRING = "STRING",
  UNKNOWN = "UNKNOWN",
}

export const DataTypeSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  isPredefined: z.ZodDefault<z.ZodBoolean>;
  declarationStyle: z.ZodOptional<z.ZodString>;
  declarationStylePlugin: z.ZodOptional<z.ZodString>;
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
  isPredefined: z.boolean().default(false),
  // Shape only, no z.enum: the value list stays with the code-generator-service, which reads it
  // from templates and plugins at runtime. Absent means the template decides.
  declarationStyle: z
    .string()
    .min(1, "declarationStyle must not be empty")
    .max(64, "declarationStyle must be at most 64 characters")
    .regex(
      SAFE_SLUG_CHARS,
      "declarationStyle must be lowercase words separated by hyphens",
    )
    .optional(),
  // Absent means a built-in style, or a row written before styles named their plugin.
  declarationStylePlugin: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(
      pluginIdPattern,
      "declarationStylePlugin must be a plugin id such as genara/zod",
    )
    .optional(),
});

export type DataType = z.infer<typeof DataTypeSchema>;
