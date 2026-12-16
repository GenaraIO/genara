import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

// A database name doubles as folder, Kubernetes object and Postgres name: lower-case letter first, then letters, digits, "-"; 2-63 chars, no trailing "-".
const databaseNamePattern = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

// A tool's name is its workload, Kubernetes object and identity: lower-case letter first, then letters, digits, "-"; 2-63 chars, no trailing "-".
const toolNamePattern = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

type ResourceShape = {
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
};

const resource = (
  pattern: RegExp,
  message: string,
): z.ZodObject<ResourceShape> =>
  z.object({
    id: z.string().regex(idPattern, "Invalid ID format").optional(),
    projectId: z.string().optional(),
    createdAt: timestampType,
    updatedAt: timestampType,
    name: z.string().trim().regex(pattern, message),
    description: descriptionType,
  });

// Read for old projects only since 9.10.0: `kind` replaces it, and a database without one is PostgreSQL, as every one before 9.6.0.
export const DATABASE_ENGINES = ["postgresql", "mongodb"] as const;
// What a database holds, abstractly: tables, collections, key-value pairs or vectors. A plugin offers a kind; the spec names no engine.
export const DATABASE_KINDS = [
  "relational",
  "collection",
  "keyvalue",
  "vector",
] as const;
// How strictly a document database checks writes against its collections: validationAction error, warn, or no validator.
export const DOCUMENT_VALIDATION = ["strict", "warn", "off"] as const;

export type DatabaseEngine = (typeof DATABASE_ENGINES)[number];
export type DatabaseKind = (typeof DATABASE_KINDS)[number];
export type DocumentValidation = (typeof DOCUMENT_VALIDATION)[number];

type DatabaseShape = ResourceShape & {
  engine: z.ZodOptional<
    z.ZodEnum<{ postgresql: "postgresql"; mongodb: "mongodb" }>
  >;
  kind: z.ZodOptional<
    z.ZodEnum<{
      relational: "relational";
      collection: "collection";
      keyvalue: "keyvalue";
      vector: "vector";
    }>
  >;
  validation: z.ZodOptional<
    z.ZodEnum<{ strict: "strict"; warn: "warn"; off: "off" }>
  >;
};

/** A database of the project: it owns its tables or collections and migrates itself; services reach it through workflow arrows. */
export const DatabaseSchema: z.ZodObject<DatabaseShape> = resource(
  databaseNamePattern,
  "Database name must be 2-63 lower-case letters, digits or dashes, starting with a letter",
).extend({
  engine: z.enum(DATABASE_ENGINES).optional(),
  kind: z.enum(DATABASE_KINDS).optional(),
  validation: z.enum(DOCUMENT_VALIDATION).optional(),
});

/**
 * A tool somebody else wrote and we only run, such as GitLab CE. The spec says nothing more than its name: a plugin
 * installed on it gives it its image, its endpoints and what it deploys. It can be the source and the target of arrows.
 */
export const ExternalToolSchema: z.ZodObject<ResourceShape> = resource(
  toolNamePattern,
  "Tool name must be 2-63 lower-case letters, digits or dashes, starting with a letter",
);

export type Database = z.infer<typeof DatabaseSchema>;

/** The engine of a database; one stored without an engine is PostgreSQL. */
export const resolveEngine = (database: {
  engine?: DatabaseEngine;
}): DatabaseEngine => database.engine ?? "postgresql";
/** The kind of a database: the stored one, else derived from a legacy engine (mongodb is a collection database, anything else relational). */
export const resolveKind = (database: {
  kind?: DatabaseKind;
  engine?: DatabaseEngine;
}): DatabaseKind =>
  database.kind ??
  (database.engine === "mongodb" ? "collection" : "relational");
export type ExternalTool = z.infer<typeof ExternalToolSchema>;

// What an arrow into a database grants; the effective access is the highest over all workflows.
export const ACCESS_LEVELS = ["read", "readwrite"] as const;
export type AccessLevel = (typeof ACCESS_LEVELS)[number];
