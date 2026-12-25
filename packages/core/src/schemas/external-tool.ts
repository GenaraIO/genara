import { z } from "zod";

export const toolActorTypeSchema = z.enum(["SERVICE", "PUBLIC", "AUTHENTICATED", "ROLE", "TOOL"]);

export const toolAccessEntrySchema = z.object({
  actorType: toolActorTypeSchema,
  actorRef: z.string(),
  actorId: z.string().optional(),
  endpointKey: z.string().nullable().optional(),
  flows: z.array(z.object({ id: z.string(), name: z.string() })),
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

export type ToolActorType = z.infer<typeof toolActorTypeSchema>;
export type ToolAccessEntry = z.infer<typeof toolAccessEntrySchema>;
export type ExternalToolResponse = z.infer<typeof externalToolResponseSchema>;
export type ExternalToolBody = z.infer<typeof externalToolBodySchema>;
