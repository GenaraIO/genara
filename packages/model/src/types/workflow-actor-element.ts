import { z } from "zod";
import { WorkflowPositionSchema } from "./workflow-position";
import type { WorkflowElement } from "./workflow-element";
import { idPattern, namePattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const WorkflowActorElementSchema: z.ZodObject<{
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
  type: z.ZodLiteral<"actor">;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
}> = z.object({
  // TODO: Think about that
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("actor"),
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .trim()
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
});

export type WorkflowActorElement = z.infer<typeof WorkflowActorElementSchema>;
/**
 * Type guard to check if an element is a WorkflowActorElement
 */
export function isWorkflowActorElement(
  element: WorkflowElement,
): element is WorkflowActorElement {
  return (
    element.type === "actor" && "name" in element && "description" in element
  );
}
