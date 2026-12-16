import { z } from "zod";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";
import { WorkflowPositionSchema } from "./workflow-position";
import { idPattern } from "./helpers/regex-validation-patterns";

type Position = z.ZodObject<{ x: z.ZodNumber; y: z.ZodNumber }, z.core.$strip>;

const refId = (label: string) =>
  z
    .string()
    .min(1, `${label} ID is required`)
    .max(100)
    .trim()
    .regex(idPattern, `Invalid ${label.toLowerCase()} ID format`);

export const WorkflowDatabaseElementSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  position: Position;
  type: z.ZodLiteral<"database">;
  databaseId: z.ZodString;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  position: WorkflowPositionSchema,
  type: z.literal("database"),
  databaseId: refId("Database"),
});

export type WorkflowDatabaseElement = z.infer<
  typeof WorkflowDatabaseElementSchema
>;
