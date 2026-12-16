import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import { EventTypeSchema } from "./workflow-event-type";
import type { WorkflowElement } from "./workflow-element";
import { idPattern } from "./helpers/regex-validation-patterns";

export const WorkflowEventElementSchema: z.ZodObject<
  {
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
    type: z.ZodLiteral<"event">;
    eventId: z.ZodString;
    eventType: z.ZodEnum<{
      start: "start";
      end: "end";
      intermediate: "intermediate";
    }>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("event"),
  eventId: z
    .string()
    .min(1, "Event ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid event ID format"),
  eventType: EventTypeSchema,
});

export type WorkflowEventElement = z.infer<typeof WorkflowEventElementSchema>;
/**
 * Type guard to check if an element is a WorkflowEventElement
 */
export function isWorkflowEventElement(
  element: WorkflowElement,
): element is WorkflowEventElement {
  return element.type === "event" && "eventId" in element;
}
