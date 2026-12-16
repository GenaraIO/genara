import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import type { WorkflowElement } from "./workflow-element";
import { idPattern } from "./helpers/regex-validation-patterns";

export const WorkflowEndpointElementSchema: z.ZodObject<{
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
  type: z.ZodLiteral<"endpoint">;
  endpointId: z.ZodString;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("endpoint"),
  endpointId: z
    .string()
    .min(1, "Endpoint ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid endpoint ID format"),
});

export type WorkflowEndpointElement = z.infer<
  typeof WorkflowEndpointElementSchema
>;

/**
 * Type guard to check if an element is a WorkflowEndpointElement
 */
export function isWorkflowEndpointElement(
  element: WorkflowElement,
): element is WorkflowEndpointElement {
  return element.type === "endpoint" && "endpointId" in element;
}
