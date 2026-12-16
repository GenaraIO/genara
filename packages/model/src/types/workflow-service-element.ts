import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import { idPattern } from "./helpers/regex-validation-patterns";

export const WorkflowServiceElementSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  position: z.ZodObject<{ x: z.ZodNumber; y: z.ZodNumber }, z.core.$strip>;
  type: z.ZodLiteral<"service">;
  serviceId: z.ZodString;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("service"),
  serviceId: z
    .string()
    .min(1, "Service ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid service ID format"),
});

export type WorkflowServiceElement = z.infer<
  typeof WorkflowServiceElementSchema
>;
