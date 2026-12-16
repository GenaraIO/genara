import { z } from "zod";

// Mirrors project-service's CanDeleteResult, shared by every `:id/can-delete` endpoint.
export const referenceGroupSchema = z.object({
  type: z.string(),
  label: z.string(),
  items: z.array(z.object({ id: z.string(), label: z.string() })),
});

export const canDeleteResultSchema = z.object({
  canDelete: z.boolean(),
  // The fingerprint a cascade delete carries back; only data types send it so far.
  planHash: z.string().optional(),
  references: z.array(referenceGroupSchema),
  // Information only: what stays when the entity is deleted; never a blocker.
  kept: z.array(referenceGroupSchema).optional(),
});

export type ReferenceGroup = z.infer<typeof referenceGroupSchema>;
export type CanDeleteResult = z.infer<typeof canDeleteResultSchema>;
