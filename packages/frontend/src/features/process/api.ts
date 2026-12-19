import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createCronJobSchema,
  createProcessSchema,
  cronJobListResponseSchema,
  cronJobResponseSchema,
  processListResponseSchema,
  processResponseSchema,
  updateCronJobSchema,
  updateProcessSchema,
  type CreateCronJobRequest,
  type CreateProcessRequest,
  type UpdateCronJobRequest,
  type UpdateProcessRequest,
} from "@core/schemas/process";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import type { CronJobResponse, ProcessOwner, ProcessResponse } from "./types";
import { buildCascadeParams } from "@/utils/deletePlan";

const owned = API_ENDPOINTS.PROCESSES.OWNED;

export const getProjectProcesses = async (projectId: string): Promise<ProcessResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.PROCESSES.PROJECT_LIST(projectId));
  return parseResponse(processListResponseSchema, data, "GET /:projectId/processes");
};

export const getProcesses = async (projectId: string, owner: ProcessOwner): Promise<ProcessResponse[]> => {
  const { data } = await projectAxios.get(owned(projectId, owner));
  return parseResponse(processListResponseSchema, data, "GET /processes");
};

export const getProcessCanDelete = async (
  projectId: string,
  owner: ProcessOwner,
  id: string,
): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(`${owned(projectId, owner)}/${id}/can-delete`);
  return parseResponse(canDeleteResultSchema, data, "GET /processes/:id/can-delete");
};

export const createProcess = async (
  projectId: string,
  owner: ProcessOwner,
  input: CreateProcessRequest,
): Promise<ProcessResponse> => {
  const { data } = await projectAxios.post(owned(projectId, owner), createProcessSchema.parse(input));
  return parseResponse(processResponseSchema, data, "POST /processes");
};

export const updateProcess = async (
  projectId: string,
  owner: ProcessOwner,
  id: string,
  input: UpdateProcessRequest,
): Promise<ProcessResponse> => {
  const payload = updateProcessSchema.parse(input);
  const { data } = await projectAxios.patch(`${owned(projectId, owner)}/${id}`, payload);
  return assertSaveApplied(payload, parseResponse(processResponseSchema, data, "PATCH /processes/:id"), "PATCH /processes/:id");
};

export const deleteProcess = async (projectId: string, owner: ProcessOwner, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(`${owned(projectId, owner)}/${id}`, { params: buildCascadeParams(plan) });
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

