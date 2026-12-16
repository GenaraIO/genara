import { z } from "zod";
import { isCronSchedule, isTimeZone } from "@genara-io/sdk-spec";
import { nameSchema } from "./common";
import { freeTextSchema } from "@/utils/sanitize-helper";

// Not optional, unlike other entities: project-service's Process requires it ("" is fine).
const processDescription = freeTextSchema(500, "ERR_CLIENT_DESCRIPTION_TOO_LONG");

export const createProcessSchema = z
  .object({
    name: nameSchema(100, "ERR_PROCESS_NAME_REQUIRED", "ERR_PROCESS_NAME_TOO_LONG"),
    description: processDescription,
  })
  .strict();

export const updateProcessSchema = z
  .object({
    name: nameSchema(100, "ERR_PROCESS_NAME_REQUIRED", "ERR_PROCESS_NAME_TOO_LONG").optional(),
    description: processDescription.optional(),
  })
  .strict();

export type CreateProcessRequest = z.infer<typeof createProcessSchema>;
export type UpdateProcessRequest = z.infer<typeof updateProcessSchema>;

// A process runs on exactly one service (spec 10.0.0).
export const processResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  serviceId: z.string(),
  name: z.string(),
  description: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const processListResponseSchema = z.array(processResponseSchema);

const cronJobName = nameSchema(100, "ERR_CRON_JOB_NAME_REQUIRED", "ERR_CRON_JOB_NAME_TOO_LONG");

// Five-field cron and an IANA zone, as the specification takes them.
const cronJobSchedule = z.string().trim().refine(isCronSchedule, "ERR_CRON_JOB_SCHEDULE_INVALID");
const cronJobTimezone = z.string().trim().refine(isTimeZone, "ERR_CRON_JOB_TIMEZONE_INVALID");

export const createCronJobSchema = z
  .object({ name: cronJobName, description: processDescription.optional(), schedule: cronJobSchedule, timezone: cronJobTimezone })
  .strict();
export const updateCronJobSchema = z
  .object({ name: cronJobName.optional(), description: processDescription.optional(), schedule: cronJobSchedule.optional(), timezone: cronJobTimezone.optional() })
  .strict();

export type CreateCronJobRequest = z.infer<typeof createCronJobSchema>;
export type UpdateCronJobRequest = z.infer<typeof updateCronJobSchema>;

export const cronJobResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  schedule: z.string(),
  timezone: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const cronJobListResponseSchema = z.array(cronJobResponseSchema);
