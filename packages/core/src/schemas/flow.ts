import { z } from "zod";
import { ELEMENT_TYPES } from "@genara-io/model";
import { descriptionSchema, nameSchema } from "./common";

export const elementTypeSchema = z.enum(ELEMENT_TYPES);
export type ElementTypeName = z.infer<typeof elementTypeSchema>;

const endpointKey = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/);

/** One end of a connection, or what a node of a flow shows: its kind and id; a tool's end optionally one manifest endpoint. */
export const elementRefSchema = z.object({ type: elementTypeSchema, id: z.string().min(1), endpointKey: endpointKey.optional() }).strict();
export type ElementRefRequest = z.infer<typeof elementRefSchema>;

/** A ref with what it shows: the label, the service it belongs to, or `missing` when its element is gone. */
export const refViewSchema = z.object({
  type: elementTypeSchema,
  id: z.string(),
  endpointKey: z.string().optional(),
  label: z.string(),
  detail: z.string().optional(),
  serviceId: z.string().optional(),
  missing: z.boolean().optional(),
});
export type RefView = z.infer<typeof refViewSchema>;

export const flowPositionSchema = z.object({ x: z.number(), y: z.number() });
export type FlowPosition = z.infer<typeof flowPositionSchema>;

export const flowNodeSchema = z.object({ key: z.string(), ref: refViewSchema, position: flowPositionSchema });
export const flowEdgeSchema = z.object({
  key: z.string(),
  connectionId: z.string(),
  fromNode: z.string(),
  toNode: z.string(),
  access: z.enum(["read", "readwrite"]).optional(),
});

export const flowResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  nodes: z.array(flowNodeSchema),
  edges: z.array(flowEdgeSchema),
  version: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const flowsResponseSchema = z.array(flowResponseSchema);

export type FlowResponse = z.infer<typeof flowResponseSchema>;
export type FlowNodeResponse = z.infer<typeof flowNodeSchema>;
export type FlowEdgeResponse = z.infer<typeof flowEdgeSchema>;

export const createFlowSchema = z
  .object({
    name: nameSchema(100, "ERR_FLOW_NAME_REQUIRED", "ERR_FLOW_NAME_TOO_LONG"),
    description: descriptionSchema(),
  })
  .strict();

export const updateFlowSchema = createFlowSchema.partial().strict();

export type CreateFlowRequest = z.infer<typeof createFlowSchema>;
export type UpdateFlowRequest = z.infer<typeof updateFlowSchema>;

const keySchema = z.string().min(1).max(100);

/**
 * A flow as the canvas saves it. An edge names its two nodes; its connection is the one between their refs, created when
 * it is new. A node without a position is placed on save. The version is the one the canvas was read at.
 */
export const flowCanvasSchema = z
  .object({
    nodes: z.record(keySchema, z.object({ ref: elementRefSchema, position: flowPositionSchema.optional() }).strict(), "ERR_FLOW_STATE_INVALID"),
    edges: z.record(keySchema, z.object({ fromNode: keySchema, toNode: keySchema, connectionId: z.string().optional() }).strict(), "ERR_FLOW_STATE_INVALID"),
    version: z.number().int().min(0, "ERR_FLOW_STATE_INVALID").optional(),
  })
  .strict();
export type FlowCanvasRequest = z.infer<typeof flowCanvasSchema>;

/** The saved canvas as the server answers it. */
export const flowCanvasResponseSchema = z.object({
  nodes: z.record(z.string(), z.object({ ref: elementRefSchema, position: flowPositionSchema.optional() })),
  edges: z.record(z.string(), z.object({ fromNode: z.string(), toNode: z.string(), connectionId: z.string().optional() })),
  version: z.number(),
});

export const flowCanvasResultSchema = z.object({ success: z.literal(true), version: z.number().optional(), createdConnections: z.number() });

/** Draws a connection on a flow: one that exists, by id or by its two ends. */
export const flowAddSchema = z.union([
  z.object({ connectionId: z.string().min(1) }).strict(),
  z.object({ from: elementRefSchema, to: elementRefSchema }).strict(),
]);
export type FlowAddRequest = z.infer<typeof flowAddSchema>;

export const paletteEntrySchema = z.object({ id: z.string(), label: z.string(), detail: z.string().optional(), serviceId: z.string().optional() });

/** What a node can show, by kind; services to group endpoints and functions by. */
export const flowPaletteSchema = z.object({
  endpoints: z.array(paletteEntrySchema),
  functions: z.array(paletteEntrySchema),
  events: z.array(paletteEntrySchema),
  cronJobs: z.array(paletteEntrySchema),
  databases: z.array(paletteEntrySchema),
  tools: z.array(paletteEntrySchema),
  actors: z.array(paletteEntrySchema),
  services: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const serviceDependencySchema = z.object({
  fromServiceId: z.string(),
  toServiceId: z.string(),
  connections: z.number(),
  flows: z.array(z.object({ id: z.string(), name: z.string() })),
});
export const serviceDependenciesSchema = z.array(serviceDependencySchema);

export type PaletteEntry = z.infer<typeof paletteEntrySchema>;
export type FlowPalette = z.infer<typeof flowPaletteSchema>;
export type ServiceDependency = z.infer<typeof serviceDependencySchema>;
