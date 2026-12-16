import { z } from "zod";
import { rolePattern } from "@genara-io/sdk-spec";

export const accessActorTypeSchema = z.enum(["SERVICE", "NAMED_ACTOR", "ROLE", "AUTHENTICATED"]);

// The same rule project-service applies to a ROLE's actorRef, so the field errors before the request.
export const roleNameSchema = z.string().trim().regex(rolePattern, "ERR_ACCESS_ROLE_INVALID");

// A named actor is a workflow actor, or the built-in "World"; a ROLE is a role name in the caller's token;
// AUTHENTICATED (ref "*") is any caller with a valid token. Its one stored "false" is the deny-all marker.
export const accessMatrixActorSchema = z.object({
  type: accessActorTypeSchema,
  ref: z.string(),
  label: z.string(),
});

export const accessMatrixEndpointSchema = z.object({
  id: z.string(),
  name: z.string(),
  method: z.string(),
  path: z.string(),
  serviceId: z.string(),
});

export const accessEntrySchema = z.object({
  id: z.string(),
  endpointId: z.string(),
  actorType: accessActorTypeSchema,
  actorRef: z.string(),
  allowed: z.boolean(),
  description: z.string(),
  // The workflows whose arrows grant it (spec 9.5.0); absent from a mock or an older project-service.
  workflows: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
});

export const accessMatrixResponseSchema = z.object({
  endpoints: z.array(accessMatrixEndpointSchema),
  actors: z.array(accessMatrixActorSchema),
  entries: z.array(accessEntrySchema),
});

export const bulkAccessResponseSchema = z.object({ updated: z.number() });

export type AccessActorType = z.infer<typeof accessActorTypeSchema>;
export type AccessMatrixActor = z.infer<typeof accessMatrixActorSchema>;
export type AccessMatrixEndpoint = z.infer<typeof accessMatrixEndpointSchema>;
export type AccessEntry = z.infer<typeof accessEntrySchema>;
export type AccessMatrixResponse = z.infer<typeof accessMatrixResponseSchema>;
