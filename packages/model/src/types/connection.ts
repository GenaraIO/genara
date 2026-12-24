import { z } from "zod";
import { ElementRefSchema, refKey, type ElementRef, type ElementType } from "./element-ref";
import { hashId } from "./helpers/sha256";
import { idPattern } from "./helpers/regex-validation-patterns";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { ACCESS_LEVELS } from "./resource";

/**
 * One directed edge between two model elements, once per project: all access lives here (13.0.0). Flows only reference
 * connections; they grant nothing themselves.
 */
export const ConnectionSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    from: typeof ElementRefSchema;
    to: typeof ElementRefSchema;
    access: z.ZodOptional<z.ZodEnum<{ read: "read"; readwrite: "readwrite" }>>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  from: ElementRefSchema,
  to: ElementRefSchema,
  // Only on a connection into a database; absent means readwrite. connectionIssues enforces that.
  access: z.enum(ACCESS_LEVELS).optional(),
});

export type Connection = z.infer<typeof ConnectionSchema>;

/** The id of the connection between two ends: `cn_` and 20 base32 characters of a SHA-256 over both, so a pair has one id everywhere. */
export const connectionIdOf = (from: ElementRef, to: ElementRef): string =>
  `cn_${hashId(`${refKey(from)}>${refKey(to)}`)}`;

/** Which kinds a connection may lead to, by the kind it comes from (the table "Allowed pairs and direction" of docs/design/connections.md). */
export const CONNECTION_TARGETS: Readonly<Record<ElementType, readonly ElementType[]>> = {
  endpoint: ["database", "endpoint", "function", "externalTool", "event"],
  function: ["database", "endpoint", "function", "externalTool", "event"],
  actor: ["endpoint", "function", "externalTool"],
  externalTool: ["endpoint", "function", "externalTool"],
  cronJob: ["function"],
  event: ["endpoint", "function"],
  database: [],
};

export const pairAllowed = (from: ElementType, to: ElementType): boolean =>
  CONNECTION_TARGETS[from].includes(to);

/** Kinds that sit at one end only: nothing flows out of a database, into a cron job or into an actor. */
export const ONE_WAY_TYPES: readonly ElementType[] = ["database", "cronJob", "actor"];

/** The kinds that call or are called in code: the owner service of such an end is the caller or callee of a connection. */
export const SERVICE_ELEMENT_TYPES: readonly ElementType[] = ["endpoint", "function"];
