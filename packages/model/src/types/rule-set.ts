import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";
import {
  FieldConstraintsSchema,
  type FieldConstraints,
} from "./field-constraints";

// 9.23.0: a named, project-wide set of field rules for one field type. A field that follows it
// (`fields[].ruleSetId`) already carries the set's rules merged into its own `constraints`.
export const RuleSetSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  fieldType: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  constraints: z.ZodType<FieldConstraints>;
  suggestFor: z.ZodOptional<z.ZodArray<z.ZodString>>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters"),
  fieldType: z.string().trim().min(1, "Field type is required").max(100),
  description: descriptionType,
  constraints: FieldConstraintsSchema,
  // Field names the editor offers the set for first; empty or absent means never.
  suggestFor: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
});

export type RuleSet = z.infer<typeof RuleSetSchema>;
