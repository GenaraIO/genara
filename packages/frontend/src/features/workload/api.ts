import { projectAxios } from "@/api/client";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createWorkloadSchema,
  updateWorkloadSchema,
  workloadResponseSchema,
  workloadsResponseSchema,
  type CreateWorkloadRequest,
  type UpdateWorkloadRequest,
  type WorkloadResponse,
} from "@core/schemas/connection";

export const getWorkloads = async (projectId: string): Promise<WorkloadResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.WORKLOADS.LIST(projectId));
  return parseResponse(workloadsResponseSchema, data, "GET /workloads");
};

export const createWorkload = async (projectId: string, input: CreateWorkloadRequest): Promise<WorkloadResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.WORKLOADS.LIST(projectId), createWorkloadSchema.parse(input));
  return parseResponse(workloadResponseSchema, data, "POST /workloads");
};

export const updateWorkload = async (projectId: string, id: string, input: UpdateWorkloadRequest): Promise<WorkloadResponse> => {
  const payload = updateWorkloadSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.WORKLOADS.ITEM(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(workloadResponseSchema, data, "PATCH /workloads/:id"), "PATCH /workloads/:id");
};

/** Its services stay; each then runs on its own. */
export const deleteWorkload = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.WORKLOADS.ITEM(projectId, id));
};
