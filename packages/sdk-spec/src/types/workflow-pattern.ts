import { z } from "zod";

export const WorkflowPatternSchema: z.ZodEnum<{
  "actor-endpoint-service": "actor-endpoint-service";
  "service-endpoint-service": "service-endpoint-service";
  "service-triggers-event": "service-triggers-event";
  "service-starts-process": "service-starts-process";
  "event-starts-process": "event-starts-process";
  "process-endpoint-service": "process-endpoint-service";
  "process-triggers-event": "process-triggers-event";
  "process-starts-process": "process-starts-process";
}> = z.enum([
  "actor-endpoint-service",
  "service-endpoint-service",
  "service-triggers-event",
  "service-starts-process",
  "event-starts-process",
  "process-endpoint-service",
  "process-triggers-event",
  "process-starts-process",
]);

export const WorkflowInteractionTypeSchema: z.ZodEnum<{
  calls: "calls";
  triggers: "triggers";
  starts: "starts";
}> = z.enum(["calls", "triggers", "starts"]);

export type WorkflowPattern = z.infer<typeof WorkflowPatternSchema>;
export type WorkflowInteractionType = z.infer<
  typeof WorkflowInteractionTypeSchema
>;
