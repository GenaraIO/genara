import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { idPattern } from "./helpers/regex-validation-patterns";
import { ACCESS_LEVELS } from "./resource";

export const WorkflowConnectorSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    originId: z.ZodString;
    destinationId: z.ZodString;
    access: z.ZodOptional<z.ZodEnum<{ read: "read"; readwrite: "readwrite" }>>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  originId: z
    .string()
    .min(1, "Origin ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid origin ID format"),
  destinationId: z
    .string()
    .min(1, "Destination ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid destination ID format"),
  // Only on an arrow into a database; the specification's own check enforces that.
  access: z.enum(ACCESS_LEVELS).optional(),
});

export type WorkflowConnector = z.infer<typeof WorkflowConnectorSchema>;
