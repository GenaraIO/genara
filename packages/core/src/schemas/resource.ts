import { DATABASE_KINDS } from "@genara-io/model";
import { z } from "zod";

export const accessLevelSchema = z.enum(["read", "readwrite"]);

export const databaseEngineSchema = z.enum(["postgresql", "mongodb"]);
export const databaseKindSchema = z.enum(DATABASE_KINDS);
export const documentValidationSchema = z.enum(["strict", "warn", "off"]);

export const resourceResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  // The engine of the plugin that serves the database (sqlite, postgresql, valkey …), else the legacy one of its kind.
  engine: z.string().optional(),
  kind: databaseKindSchema.optional(),
  validation: documentValidationSchema.optional(),
  tables: z.number().optional(),
  collections: z.number().optional(),
  access: z.array(
    z.object({
      serviceId: z.string(),
      level: accessLevelSchema,
      workflows: z.array(z.object({ id: z.string(), name: z.string() })),
    }),
  ),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const resourceBodySchema = z.object({
  name: z.string(),
  description: z.string().nullable().optional(),
  kind: databaseKindSchema.optional(),
  validation: documentValidationSchema.optional(),
});

export type AccessLevel = z.infer<typeof accessLevelSchema>;
export type DatabaseEngine = z.infer<typeof databaseEngineSchema>;
export type DatabaseKind = z.infer<typeof databaseKindSchema>;
export type DocumentValidation = z.infer<typeof documentValidationSchema>;
export type ResourceResponse = z.infer<typeof resourceResponseSchema>;
export type ResourceBody = z.infer<typeof resourceBodySchema>;
export type ResourceKind = "databases";
