import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import { idPattern } from "./helpers/regex-validation-patterns";

// The key of an endpoint the tool's plugin declares in its manifest: letters, digits, "-" and "_", 1-60 chars.
const endpointKeyPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;

export const WorkflowToolElementSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  position: z.ZodObject<{ x: z.ZodNumber; y: z.ZodNumber }, z.core.$strip>;
  type: z.ZodLiteral<"externalTool">;
  toolId: z.ZodString;
  endpointKey: z.ZodOptional<z.ZodString>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("externalTool"),
  toolId: z
    .string()
    .min(1, "Tool ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid tool ID format"),
  endpointKey: z
    .string()
    .regex(endpointKeyPattern, "Invalid endpoint key")
    .optional(),
});

export type WorkflowToolElement = z.infer<typeof WorkflowToolElementSchema>;
