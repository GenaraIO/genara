import { z } from "zod";

export const toolActorTypeSchema = z.enum(["SERVICE", "NAMED_ACTOR", "TOOL"]);

export const toolAccessEntrySchema = z.object({
  actorType: toolActorTypeSchema,
  actorRef: z.string(),
  endpointKey: z.string().nullable().optional(),
  workflows: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const externalToolResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  access: z.array(toolAccessEntrySchema).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const externalToolBodySchema = z.object({
  name: z.string(),
  description: z.string().nullable().optional(),
});

// A plugin endpoint key: letters, digits, "-" and "_", 1-60 chars, starting with a letter or digit.
export const toolEndpointKeyPattern = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;

export const toolGrantBodySchema = z.object({ serviceId: z.string(), endpointKey: z.string().regex(toolEndpointKeyPattern).optional() });

export type ToolActorType = z.infer<typeof toolActorTypeSchema>;
export type ToolAccessEntry = z.infer<typeof toolAccessEntrySchema>;
export type ExternalToolResponse = z.infer<typeof externalToolResponseSchema>;
export type ExternalToolBody = z.infer<typeof externalToolBodySchema>;
