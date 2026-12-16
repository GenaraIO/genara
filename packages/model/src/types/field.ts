import { z } from "zod";
import {
  fieldNamePattern,
  idPattern,
} from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";
import {
  FieldConstraintsSchema,
  type FieldConstraints,
} from "./field-constraints";
import { EnumValuesSchema } from "./enum";

export const FieldSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  parentDataTypeId: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  isRequired: z.ZodBoolean;
  isNullable: z.ZodOptional<z.ZodBoolean>;
  dataTypeId: z.ZodString;
  isArray: z.ZodOptional<z.ZodBoolean>;
  constraints: z.ZodOptional<z.ZodType<FieldConstraints>>;
  enumId: z.ZodOptional<z.ZodString>;
  enumValues: z.ZodOptional<typeof EnumValuesSchema>;
  inheritedFrom: z.ZodOptional<z.ZodString>;
  ruleSetId: z.ZodOptional<z.ZodString>;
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
    .regex(fieldNamePattern, "Name contains invalid characters"),
  parentDataTypeId: z
    .string()
    .min(1, "Parent data type ID is required")
    .max(100, "Parent data type ID must be less than 100 characters")
    .trim()
    .regex(idPattern, "Invalid parent data type ID format"),
  description: descriptionType,
  isRequired: z.boolean(),
  // 9.27.0: the value may be null; `isRequired` alone says whether it may be absent. Absent means false.
  isNullable: z.boolean().optional(),
  dataTypeId: z
    .string()
    .min(1, "Data type ID is required")
    .max(100, "Data type ID must be less than 100 characters")
    .trim()
    .regex(idPattern, "Invalid data type ID format"),
  isArray: z.boolean().optional(),
  // 9.18.0: stays when the declaration style changes; a style that cannot render one skips it.
  constraints: FieldConstraintsSchema.optional(),
  enumId: z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, "Invalid enum ID format")
    .optional(),
  enumValues: EnumValuesSchema.optional(),
  // 9.22.0: set on a copy of a base type's field; the parent is the type that inherits it.
  inheritedFrom: z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, "Invalid inherited-from data type ID format")
    .optional(),
  // 9.23.0: the rule set the field follows; `constraints` already carries its rules merged in.
  ruleSetId: z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, "Invalid rule set ID format")
    .optional(),
});

export type Field = z.infer<typeof FieldSchema>;
