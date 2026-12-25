import { z } from "zod";
import {
  idPattern,
  namePattern,
  rolePattern,
} from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

/** Who an actor is, as the callee checks it: anyone, any valid token, or a token whose role claim holds `role`. */
export type ActorIdentity =
  | { kind: "public" }
  | { kind: "authenticated" }
  | { kind: "role"; role: string };

export const ActorIdentitySchema: z.ZodType<ActorIdentity> = z.discriminatedUnion(
  "kind",
  [
    z.object({ kind: z.literal("public") }),
    z.object({ kind: z.literal("authenticated") }),
    z.object({
      kind: z.literal("role"),
      role: z.string().trim().regex(rolePattern, "Invalid role"),
    }),
  ],
);

/**
 * An identity that is no workload: anyone (`World`), any signed-in caller, or a role of the token. Once per project; it is
 * the origin of a connection, like an endpoint or a function (13.0.0).
 */
export const ActorSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    identity: z.ZodType<ActorIdentity>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  // As the actor element of a workflow took it before 13.0.0, so every migrated name stays valid.
  name: z
    .string()
    .trim()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
  identity: ActorIdentitySchema,
});

export type Actor = z.infer<typeof ActorSchema>;

/** The actor every project has that makes an endpoint public. */
export const WORLD_ACTOR_NAME = "World";
/** The actor every project has for any caller with a valid token. */
export const SIGNED_IN_ACTOR_NAME = "Signed in";
