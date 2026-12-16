import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { idPattern } from "./helpers/regex-validation-patterns";

export const EndpointResponseAssociation: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  httpStatusCode: z.ZodInt;
  endpointId: z.ZodString;
  dataTypeId: z.ZodOptional<z.ZodString>;
  isArray: z.ZodOptional<z.ZodBoolean>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  httpStatusCode: z.int().max(999).min(100),
  endpointId: z
    .string()
    .min(1, "Endpoint ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid endpoint ID format"),
  dataTypeId: z
    .string()
    .min(1, "Data type ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid data type ID format")
    .optional(),
  isArray: z.boolean().optional(),
});
