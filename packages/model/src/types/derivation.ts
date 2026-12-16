import z from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { idPattern } from "./helpers/regex-validation-patterns";

export const DerivationSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  dataTypeId: z.ZodString;
  baseDataTypeId: z.ZodString;
  position: z.ZodOptional<z.ZodNumber>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  dataTypeId: z
    .string()
    .min(1, "Data type ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid data type ID format"),
  baseDataTypeId: z
    .string()
    .min(1, "Base data type ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid base data type ID format"),
  // 9.22.0: the order of a type's bases, 0 first. On a field name two bases share, the lower one wins.
  position: z.number().int().min(0).optional(),
});

export type Derivation = z.infer<typeof DerivationSchema>;
