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

// The caller side of an access rule is an actor, not just a service — workflow-pattern.ts
// already names "actor-endpoint-service" as its own case, distinct from
// "service-endpoint-service". A NAMED_ACTOR's actorRef is a name (e.g. "World", or a
// WorkflowActorElement's name); a SERVICE's actorRef is the serviceId, mirrored into the
// legacy `serviceId` field so existing service-only consumers keep working unchanged.
// A ROLE's actorRef is a role name from the caller's token (e.g. "admin"), not an identity (9.24.0).
// AUTHENTICATED is any caller with a valid token; its actorRef is always AUTHENTICATED_ACTOR_REF (9.25.0).
export const AccessActorTypeSchema: z.ZodEnum<{
  SERVICE: "SERVICE";
  NAMED_ACTOR: "NAMED_ACTOR";
  ROLE: "ROLE";
  AUTHENTICATED: "AUTHENTICATED";
}> = z.enum(["SERVICE", "NAMED_ACTOR", "ROLE", "AUTHENTICATED"]);

/** The one actorRef of an AUTHENTICATED entry: it names no identity and no role. */
export const AUTHENTICATED_ACTOR_REF = "*";

/**
 * The deny-all marker: an AUTHENTICATED entry with `allowed: false`. Other entries with `allowed: false` grant and
 * protect nothing; this one protects the endpoint and grants nobody, so only other allowed entries still let a caller in.
 * An import writes it when it sees auth on a route but cannot read the rule.
 */
export const isDenyAllEntry = (
  entry: Pick<AccessEntry, "actorType" | "allowed">,
): boolean => entry.actorType === "AUTHENTICATED" && !entry.allowed;

export type AccessActorType = z.infer<typeof AccessActorTypeSchema>;

export const AccessEntrySchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  endpointId: z.ZodString;
  actorType: typeof AccessActorTypeSchema;
  actorRef: z.ZodString;
  // Derived: equals actorRef when actorType is SERVICE, absent otherwise. Kept only so
  // code written against the pre-actor shape keeps compiling; new code should read actorRef.
  serviceId: z.ZodOptional<z.ZodString>;
  description: z.ZodOptional<z.ZodString>;
  allowed: z.ZodBoolean;
}> = z
  .object({
    id: z.string().regex(idPattern, "Invalid ID format").optional(),
    projectId: z.string().optional(),
    createdAt: timestampType,
    updatedAt: timestampType,
    endpointId: z
      .string()
      .min(1, "Endpoint ID is required")
      .max(100)
      .trim()
      .regex(idPattern, "Invalid endpoint ID format"),
    actorType: AccessActorTypeSchema,
    // Its pattern depends on actorType, so superRefine checks it.
    actorRef: z.string().min(1, "Actor reference is required").max(150).trim(),
    serviceId: z
      .string()
      .max(100)
      .trim()
      .regex(idPattern, "Invalid service ID format")
      .optional(),
    description: descriptionType,
    allowed: z.boolean(),
  })
  .superRefine((entry, ctx) => {
    if (entry.actorType === "SERVICE" || entry.actorType === "NAMED_ACTOR") {
      if (!namePattern.test(entry.actorRef)) {
        ctx.addIssue({
          code: "custom",
          path: ["actorRef"],
          message: "Invalid actor reference format",
        });
      }
      return;
    }
    if (entry.actorType === "ROLE" && !rolePattern.test(entry.actorRef)) {
      ctx.addIssue({
        code: "custom",
        path: ["actorRef"],
        message: "Invalid role name format",
      });
    }
    if (
      entry.actorType === "AUTHENTICATED" &&
      entry.actorRef !== AUTHENTICATED_ACTOR_REF
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["actorRef"],
        message: `An AUTHENTICATED entry's actorRef is "${AUTHENTICATED_ACTOR_REF}"`,
      });
    }
    if (entry.serviceId !== undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["serviceId"],
        message: `A ${entry.actorType} entry has no service ID`,
      });
    }
  });

export type AccessEntry = z.infer<typeof AccessEntrySchema>;
