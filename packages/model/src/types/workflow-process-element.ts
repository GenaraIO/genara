import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import type { WorkflowElement } from "./workflow-element";
import { idPattern } from "./helpers/regex-validation-patterns";

export const WorkflowProcessElementSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  position: z.ZodObject<
    {
      x: z.ZodNumber;
      y: z.ZodNumber;
    },
    z.core.$strip
  >;
  type: z.ZodLiteral<"process">;
  processId: z.ZodString;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("process"),
  processId: z
    .string()
    .min(1, "Process ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid process ID format"),
});

export type WorkflowProcessElement = z.infer<
  typeof WorkflowProcessElementSchema
>;

/**
 * Type guard to check if an element is a WorkflowProcessElement
 */
export function isWorkflowProcessElement(
  element: WorkflowElement,
): element is WorkflowProcessElement {
  return element.type === "process" && "processId" in element;
}
