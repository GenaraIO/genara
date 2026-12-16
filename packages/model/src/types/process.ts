import { z } from "zod";
import { namePattern, idPattern } from "./helpers/regex-validation-patterns";
import { timestampType, type TimestampType } from "./helpers/common-zod-types";

// Required, not `descriptionType` (that one is optional) — Prisma's Process.description is a
// required column (empty string allowed, undefined is not), unlike every other entity's.
const requiredDescriptionType: z.ZodString = z
  .string()
  .trim()
  .max(500, "Description must be less than 500 characters");

export const ProcessSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodString;
    serviceId: z.ZodString;
  },
  z.core.$strip
> = z.object({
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
  description: requiredDescriptionType,
  // The service it runs on, its one workload; the specification checks that it exists, see processIssues.
  serviceId: z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, "Invalid service ID format"),
});

export type Process = z.infer<typeof ProcessSchema>;

/** Every message processIssues can report, by key. */
export const PROCESS_ISSUES = {
  serviceMissing: "Process names a service that does not exist",
} as const;

type OwnerView = {
  processes: Record<string, { serviceId?: string }>;
  services: Record<string, unknown>;
};

/** Ownership problems of the processes, as [path, message] pairs. */
export function processIssues(spec: OwnerView): [string[], string][] {
  const issues: [string[], string][] = [];
  for (const [id, process] of Object.entries(spec.processes)) {
    if (!process.serviceId || !(process.serviceId in spec.services)) {
      issues.push([[id, "serviceId"], PROCESS_ISSUES.serviceMissing]);
    }
  }
  return issues;
}
