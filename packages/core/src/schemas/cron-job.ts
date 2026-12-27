import { z } from "zod";
import { isCronSchedule, isTimeZone } from "@genara-io/model";
import { nameSchema } from "./common";
import { freeTextSchema } from "../utils/sanitize-helper";

const cronJobDescription = freeTextSchema(500, "ERR_CLIENT_DESCRIPTION_TOO_LONG");

const cronJobName = nameSchema(100, "ERR_CRON_JOB_NAME_REQUIRED", "ERR_CRON_JOB_NAME_TOO_LONG");

// Five-field cron and an IANA zone, as the specification takes them.
const cronJobSchedule = z.string().trim().refine(isCronSchedule, "ERR_CRON_JOB_SCHEDULE_INVALID");
const cronJobTimezone = z.string().trim().refine(isTimeZone, "ERR_CRON_JOB_TIMEZONE_INVALID");

export const createCronJobSchema = z
  .object({ name: cronJobName, description: cronJobDescription.optional(), schedule: cronJobSchedule, timezone: cronJobTimezone.default("UTC") })
  .strict();
export const updateCronJobSchema = z
  .object({ name: cronJobName.optional(), description: cronJobDescription.optional(), schedule: cronJobSchedule.optional(), timezone: cronJobTimezone.optional() })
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
