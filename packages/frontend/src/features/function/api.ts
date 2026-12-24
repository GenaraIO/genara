import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createFunctionSchema,
  functionListResponseSchema,
  functionResponseSchema,
  updateFunctionSchema,
  type CreateFunctionRequest,
  type FunctionResponse,
  type UpdateFunctionRequest,
} from "@core/schemas/function";
import {
  createCronJobSchema,
  cronJobListResponseSchema,
  cronJobResponseSchema,
  updateCronJobSchema,
  type CreateCronJobRequest,
  type UpdateCronJobRequest,
} from "@core/schemas/cron-job";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import type { CronJobResponse } from "./types";
import { buildCascadeParams } from "@/utils/deletePlan";

/** Every function of the project, or of one service. */
export const getFunctions = async (projectId: string, serviceId?: string): Promise<FunctionResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FUNCTIONS.LIST(projectId), { params: serviceId ? { serviceId } : undefined });
  return parseResponse(functionListResponseSchema, data, "GET /functions");
};

export const getFunctionCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FUNCTIONS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /functions/:id/can-delete");
};

export const createFunction = async (projectId: string, input: CreateFunctionRequest): Promise<FunctionResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.FUNCTIONS.LIST(projectId), createFunctionSchema.parse(input));
  return parseResponse(functionResponseSchema, data, "POST /functions");
};

export const updateFunction = async (projectId: string, id: string, input: UpdateFunctionRequest): Promise<FunctionResponse> => {
  const payload = updateFunctionSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.FUNCTIONS.ITEM(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(functionResponseSchema, data, "PATCH /functions/:id"), "PATCH /functions/:id");
};

/** With the plan of the check, the function's connections go along. */
export const deleteFunction = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.FUNCTIONS.ITEM(projectId, id), { params: buildCascadeParams(plan) });
};

export const getCronJobs = async (projectId: string): Promise<CronJobResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.CRON_JOBS.LIST(projectId));
  return parseResponse(cronJobListResponseSchema, data, "GET /cron-jobs");
};

export const getCronJobCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.CRON_JOBS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /cron-jobs/:id/can-delete");
};

export const createCronJob = async (projectId: string, input: CreateCronJobRequest): Promise<CronJobResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.CRON_JOBS.LIST(projectId), createCronJobSchema.parse(input));
  return parseResponse(cronJobResponseSchema, data, "POST /cron-jobs");
};

export const updateCronJob = async (projectId: string, id: string, input: UpdateCronJobRequest): Promise<CronJobResponse> => {
  const payload = updateCronJobSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.CRON_JOBS.ONE(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(cronJobResponseSchema, data, "PATCH /cron-jobs/:id"), "PATCH /cron-jobs/:id");
};

export const deleteCronJob = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.CRON_JOBS.ONE(projectId, id), { params: buildCascadeParams(plan) });
};
