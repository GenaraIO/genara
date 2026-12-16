import { z } from "zod";
import { WorkflowEndpointElementSchema } from "./workflow-endpoint-element";
import { WorkflowEventElementSchema } from "./workflow-event-element";
import { WorkflowProcessElementSchema } from "./workflow-process-element";
import { WorkflowActorElementSchema } from "./workflow-actor-element";
import { WorkflowCronJobElementSchema } from "./workflow-cron-job-element";
import { WorkflowServiceElementSchema } from "./workflow-service-element";
import { WorkflowToolElementSchema } from "./workflow-tool-element";
import { WorkflowDatabaseElementSchema } from "./workflow-resource-element";

export const WorkflowElementSchema: z.ZodUnion<
  readonly [
    typeof WorkflowEndpointElementSchema,
    typeof WorkflowEventElementSchema,
    typeof WorkflowProcessElementSchema,
    typeof WorkflowActorElementSchema,
    typeof WorkflowCronJobElementSchema,
    typeof WorkflowDatabaseElementSchema,
    typeof WorkflowServiceElementSchema,
    typeof WorkflowToolElementSchema,
  ]
> = z.union([
  WorkflowEndpointElementSchema,
  WorkflowEventElementSchema,
  WorkflowProcessElementSchema,
  WorkflowActorElementSchema,
  WorkflowCronJobElementSchema,
  WorkflowDatabaseElementSchema,
  WorkflowServiceElementSchema,
  WorkflowToolElementSchema,
]);

export type WorkflowElement = z.infer<typeof WorkflowElementSchema>;
