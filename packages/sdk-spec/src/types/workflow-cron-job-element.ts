import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import type { WorkflowElement } from "./workflow-element";
import { idPattern } from "./helpers/regex-validation-patterns";

/** A cron job drawn in a workflow: it points at the spec's cron job, and its arrows to processes say what it starts. */
export const WorkflowCronJobElementSchema: z.ZodObject<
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
    type: z.ZodLiteral<"cronJob">;
    cronJobId: z.ZodString;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("cronJob"),
  cronJobId: z
    .string()
    .min(1, "Cron job ID is required")
    .max(100)
    .trim()
    .regex(idPattern, "Invalid cron job ID format"),
});

export type WorkflowCronJobElement = z.infer<
  typeof WorkflowCronJobElementSchema
>;

export function isWorkflowCronJobElement(
  element: WorkflowElement,
): element is WorkflowCronJobElement {
  return element.type === "cronJob" && "cronJobId" in element;
}
