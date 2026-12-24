import { z } from "zod";
import { ElementRefSchema } from "./element-ref";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  displayNameType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

const keyType = (label: string): z.ZodString =>
  z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, `Invalid ${label} key format`);

export const FlowPositionSchema: z.ZodObject<
  { x: z.ZodNumber; y: z.ZodNumber },
  z.core.$strip
> = z.object({ x: z.number(), y: z.number() });

export type FlowPosition = z.infer<typeof FlowPositionSchema>;

/** One placed end of a flow, or several merged ends of the same element. One element may have several nodes on one flow. */
export const FlowNodeSchema: z.ZodObject<
  { ref: typeof ElementRefSchema; position: typeof FlowPositionSchema },
  z.core.$strip
> = z.object({ ref: ElementRefSchema, position: FlowPositionSchema });

export type FlowNode = z.infer<typeof FlowNodeSchema>;

/** One connection of the flow, between two of its nodes. */
export const FlowEdgeSchema: z.ZodObject<
  { connectionId: z.ZodString; fromNode: z.ZodString; toNode: z.ZodString },
  z.core.$strip
> = z.object({
  connectionId: keyType("connection"),
  fromNode: keyType("node"),
  toNode: keyType("node"),
});

export type FlowEdge = z.infer<typeof FlowEdgeSchema>;

/** A named, described set of connections and where their ends sit: the readable view of one data flow (13.0.0, was a workflow). */
export const FlowSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    nodes: z.ZodRecord<z.ZodString, typeof FlowNodeSchema>;
    edges: z.ZodRecord<z.ZodString, typeof FlowEdgeSchema>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  // Letters of any script, as the platform takes them: "Datentyp ändern".
  name: displayNameType,
  description: descriptionType,
  nodes: z.record(keyType("node"), FlowNodeSchema),
  edges: z.record(keyType("edge"), FlowEdgeSchema),
});

export type Flow = z.infer<typeof FlowSchema>;
