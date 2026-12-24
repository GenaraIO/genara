export type { FunctionResponse } from "@core/schemas/function";

/** The when: a schedule that starts functions; its connections say which. */
export interface CronJobResponse {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  schedule: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}
