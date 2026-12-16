import { z } from "zod";
import { idPattern, namePattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const ServiceSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  baseUrl: z.ZodOptional<z.ZodString>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .trim()
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
  // The service's base path, e.g. /api/orders: a leading slash, up to 200 characters.
  baseUrl: z
    .string()
    .max(200, "Base path must be less than 200 characters")
    .startsWith("/", "Base path must start with a slash")
    .optional(),
});

export type Service = z.infer<typeof ServiceSchema>;
