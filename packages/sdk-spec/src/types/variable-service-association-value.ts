import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { idPattern } from "./helpers/regex-validation-patterns";
import { ENV_VALUE_MAX_LENGTH } from "./variable";

export const VariableServiceAssociationValue: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  serviceId: z.ZodString;
  variableId: z.ZodString;
  overrideValue: z.ZodOptional<z.ZodString>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  serviceId: z
    .string()
    .min(1, "Service ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid service ID format"),
  variableId: z
    .string()
    .min(1, "Variable ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid variable ID format"),
  overrideValue: z.string().max(ENV_VALUE_MAX_LENGTH).optional(),
});
