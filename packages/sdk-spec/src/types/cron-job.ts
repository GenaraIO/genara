import { z } from "zod";
import { idPattern, namePattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

// One cron field: "*", a number or a range, each optionally stepped, comma-separated; names and @macros are refused.
const CRON_FIELD_PATTERN =
  /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/;

// minute, hour, day of month, month, day of week (0 and 7 are both Sunday)
const CRON_BOUNDS: readonly (readonly [number, number])[] = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];

function fieldWithinBounds(
  field: string,
  [min, max]: readonly [number, number],
): boolean {
  return field.split(",").every((part) => {
    const [range, step] = part.split("/");
    if (step !== undefined && Number(step) < 1) return false;
    if (range === "*") return true;
    const [from, to = from] = range!.split("-").map(Number);
    return from! >= min && to! <= max && from! <= to!;
  });
}

/** Standard five-field cron, the form a Kubernetes CronJob `schedule` takes. */
export function isCronSchedule(schedule: string): boolean {
  const fields = schedule.trim().split(" ").filter(Boolean);
  return (
    fields.length === CRON_BOUNDS.length &&
    fields.every(
      (field, index) =>
        CRON_FIELD_PATTERN.test(field) &&
        fieldWithinBounds(field, CRON_BOUNDS[index]!),
    )
  );
}

/** An IANA time zone name the runtime knows, such as Europe/Berlin. */
export function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

/** The WHEN: a schedule that starts processes. Where its timer lives (a Kubernetes CronJob, a timer in a process) is a plugin's choice. */
export const CronJobSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  schedule: z.ZodString;
  timezone: z.ZodDefault<z.ZodString>;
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
  schedule: z.string().max(100).refine(isCronSchedule, "Invalid cron schedule"),
  timezone: z
    .string()
    .max(64)
    .refine(isTimeZone, "Unknown IANA time zone")
    .default("UTC"),
});

export type CronJob = z.infer<typeof CronJobSchema>;
