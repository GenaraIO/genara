import { z } from "zod";
import { rolePattern, workloadNamePattern } from "@genara-io/model";
import { descriptionSchema, nameSchema } from "./common";
import { elementRefSchema, refViewSchema } from "./flow";

export const accessSchema = z.enum(["read", "readwrite"]);

export const connectionResponseSchema = z.object({
  id: z.string(),
  from: refViewSchema,
  to: refViewSchema,
  access: accessSchema.optional(),
  flows: z.array(z.object({ id: z.string(), name: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const connectionsResponseSchema = z.array(connectionResponseSchema);
export type ConnectionResponse = z.infer<typeof connectionResponseSchema>;

/** Creates the connection or finds it; a one-way pair given the wrong way round is turned. With a flow it is drawn there too. */
export const createConnectionSchema = z
  .object({ from: elementRefSchema, to: elementRefSchema, access: accessSchema.optional(), flowId: z.string().min(1).optional() })
  .strict();
export type CreateConnectionRequest = z.infer<typeof createConnectionSchema>;

export const connectionResultSchema = z.object({ connection: connectionResponseSchema, created: z.boolean() });

/** Grants or revokes everything at once: the caller to every endpoint and function of the service, as it is now. */
export const bulkConnectionSchema = z
  .object({ from: elementRefSchema, serviceId: z.string().min(1), access: accessSchema.optional(), flowId: z.string().min(1).optional() })
  .strict();
export type BulkConnectionRequest = z.infer<typeof bulkConnectionSchema>;

export const bulkResultSchema = z.object({ created: z.number(), existing: z.number(), removed: z.number(), connections: connectionsResponseSchema });

/**
 * One save of many changes, all or none: `set` makes a connection or gives it exactly this access (absent means
 * readwrite), `remove` deletes by id. A connection both set and removed is refused.
 */
export const setManyConnectionsSchema = z
  .object({
    set: z.array(z.object({ from: elementRefSchema, to: elementRefSchema, access: accessSchema.optional() }).strict()).max(5000).default([]),
    remove: z.array(z.string().min(1)).max(5000).default([]),
  })
  .strict();
export type SetManyConnectionsRequest = z.input<typeof setManyConnectionsSchema>;

export const setManyResultSchema = z.object({ created: z.number(), changed: z.number(), removed: z.number() });

export const connectionQuerySchema = z
  .object({ of: z.string().min(1).optional(), flow: z.string().min(1).optional(), unflowed: z.enum(["true", "false"]).optional() })
  .strict();

const actorName = nameSchema(100, "ERR_ACTOR_NAME_REQUIRED", "ERR_ACTOR_NAME_TOO_LONG");
const role = z.string().trim().regex(rolePattern, "ERR_ACCESS_ROLE_INVALID");

export const actorIdentitySchema = z.object({ kind: z.enum(["public", "authenticated", "role"]), role: z.string().optional() });
export const actorResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  identity: actorIdentitySchema,
  builtIn: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const actorsResponseSchema = z.array(actorResponseSchema);
export type ActorResponse = z.infer<typeof actorResponseSchema>;

/** A role actor: World and Signed in come with every project. The role defaults to the name. */
export const createActorSchema = z.object({ name: actorName, description: descriptionSchema(), role: role.optional() }).strict();
export const updateActorSchema = z.object({ name: actorName.optional(), description: descriptionSchema().nullable(), role: role.optional() }).strict();
export type CreateActorRequest = z.infer<typeof createActorSchema>;
export type UpdateActorRequest = z.infer<typeof updateActorSchema>;

// A workload name as the spec takes it: what services/<name> and the app are called.
const workloadName = z.string({ error: "ERR_WORKLOAD_NAME_INVALID" }).trim().regex(workloadNamePattern, "ERR_WORKLOAD_NAME_INVALID");
const serviceIds = z.array(z.string().min(1)).min(1, "ERR_WORKLOAD_SERVICES_REQUIRED").max(500);

export const workloadResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  serviceIds: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const workloadsResponseSchema = z.array(workloadResponseSchema);
export type WorkloadResponse = z.infer<typeof workloadResponseSchema>;

export const createWorkloadSchema = z.object({ name: workloadName, description: descriptionSchema(), serviceIds }).strict();
export const updateWorkloadSchema = z.object({ name: workloadName.optional(), description: descriptionSchema().nullable(), serviceIds: serviceIds.optional() }).strict();
export type CreateWorkloadRequest = z.infer<typeof createWorkloadSchema>;
export type UpdateWorkloadRequest = z.infer<typeof updateWorkloadSchema>;
