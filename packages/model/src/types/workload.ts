import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  idType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

// The app's name is its folder services/<name>: lower-case letter first, then letters, digits and "-", 1-40 chars, as the
// `groups` option of genara/nestjs took it, so every migrated group stays valid.
/** A workload name: what services/<name> and the app are called; lower-case letters, digits and "-", 1-40 characters, a letter first. */
export const workloadNamePattern: RegExp = /^[a-z][a-z0-9-]{0,39}$/;

/** Services that run as one process (13.0.0, was the `groups` option of genara/nestjs and genara/commander). */
export const WorkloadSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    serviceIds: z.ZodArray<z.ZodString>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .trim()
    .regex(
      workloadNamePattern,
      "A workload name is lower-case letters, digits and '-', 1-40 characters, starting with a letter",
    ),
  description: descriptionType,
  serviceIds: z
    .array(idType)
    .min(1, "A workload names at least one service")
    .max(200, "A workload names at most 200 services"),
});

export type Workload = z.infer<typeof WorkloadSchema>;

type WorkloadView = {
  services?: Record<string, unknown>;
  workloads?: Record<string, { name: string; serviceIds: string[] }>;
};

/** Every message workloadIssues can report, by key. */
export const WORKLOAD_ISSUES = {
  serviceMissing: "Workload names a service that does not exist",
  serviceTwice: "A service is in at most one workload",
  nameTaken: "Two workloads have the same name",
} as const;

/** Membership problems of the workloads, as [path, message] pairs. */
export function workloadIssues(spec: WorkloadView): [string[], string][] {
  const issues: [string[], string][] = [];
  const seen = new Map<string, string>();
  const names = new Set<string>();
  for (const [id, workload] of Object.entries(spec.workloads ?? {})) {
    if (names.has(workload.name))
      issues.push([[id, "name"], WORKLOAD_ISSUES.nameTaken]);
    names.add(workload.name);
    workload.serviceIds.forEach((serviceId, index) => {
      if (!(serviceId in (spec.services ?? {})))
        issues.push([[id, "serviceIds", String(index)], WORKLOAD_ISSUES.serviceMissing]);
      else if (seen.has(serviceId) && seen.get(serviceId) !== id)
        issues.push([[id, "serviceIds", String(index)], WORKLOAD_ISSUES.serviceTwice]);
      else seen.set(serviceId, id);
    });
  }
  return issues;
}

/**
 * The workload a service runs in: the id of the workload naming it, or the service's own id when none does, since a service in
 * no workload is a workload of its own.
 */
export function workloadOf(spec: WorkloadView, serviceId: string): string {
  for (const [id, workload] of Object.entries(spec.workloads ?? {}))
    if (workload.serviceIds.includes(serviceId)) return id;
  return serviceId;
}
