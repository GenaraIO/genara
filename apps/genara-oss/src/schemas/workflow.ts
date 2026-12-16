import { z } from "zod";
import { descriptionSchema, nameSchema } from "./common";

export const workflowElementTypes = ["endpoint", "event", "process", "actor", "database", "cronJob", "service", "externalTool"] as const;
export type WorkflowElementType = (typeof workflowElementTypes)[number];

export const workflowPositionSchema = z.object({
  x: z.number(),
  y: z.number(),
});

export const workflowElementSchema = z.object({
  id: z.string(),
  type: z.enum(workflowElementTypes),
  position: workflowPositionSchema,
  // Empty when the referenced entity is gone — the wording for that case is ours, not the API's.
  label: z.string(),
  detail: z.string().optional(),
  refId: z.string().optional(),
  eventType: z.string().optional(),
  missing: z.boolean().optional(),
});

export const workflowConnectorSchema = z.object({
  id: z.string(),
  originId: z.string(),
  destinationId: z.string(),
  access: z.enum(["read", "readwrite"]).optional(),
});

export const workflowResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  elements: z.array(workflowElementSchema),
  connectors: z.array(workflowConnectorSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const workflowsResponseSchema = z.array(workflowResponseSchema);

export const workflowStateResponseSchema = z.object({ state: z.string() });

export type WorkflowResponse = z.infer<typeof workflowResponseSchema>;
export type WorkflowElementResponse = z.infer<typeof workflowElementSchema>;
export type WorkflowConnectorResponse = z.infer<typeof workflowConnectorSchema>;
export type WorkflowPosition = z.infer<typeof workflowPositionSchema>;

export const createWorkflowSchema = z
  .object({
    name: nameSchema(100, "ERR_WORKFLOW_NAME_REQUIRED", "ERR_WORKFLOW_NAME_TOO_LONG"),
    description: descriptionSchema(),
  })
  .strict();

export const updateWorkflowSchema = createWorkflowSchema.partial().strict();

export const workflowPaletteEntrySchema = z.object({
  id: z.string(),
  label: z.string(),
  detail: z.string().optional(),
  serviceId: z.string().optional(),
});

export const workflowPaletteSchema = z.object({
  endpoints: z.array(workflowPaletteEntrySchema),
  events: z.array(workflowPaletteEntrySchema),
  processes: z.array(workflowPaletteEntrySchema),
  databases: z.array(workflowPaletteEntrySchema),
  services: z.array(workflowPaletteEntrySchema).default([]),
  tools: z.array(workflowPaletteEntrySchema).default([]),
  cronJobs: z.array(workflowPaletteEntrySchema).default([]),
});

export const serviceDependencySchema = z.object({
  fromServiceId: z.string(),
  toServiceId: z.string(),
  workflows: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const serviceDependenciesSchema = z.array(serviceDependencySchema);

export type CreateWorkflowRequest = z.infer<typeof createWorkflowSchema>;
export type UpdateWorkflowRequest = z.infer<typeof updateWorkflowSchema>;
export type WorkflowPaletteEntry = z.infer<typeof workflowPaletteEntrySchema>;
export type WorkflowPalette = z.infer<typeof workflowPaletteSchema>;
export type ServiceDependency = z.infer<typeof serviceDependencySchema>;
