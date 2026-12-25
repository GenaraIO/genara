import { historyAxios, projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createServiceSchema,
  serviceListResponseSchema,
  serviceResponseSchema,
  updateServiceSchema,
} from "@core/schemas/service";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import { restoreVersionSchema } from "@core/schemas/common";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import type { EntityVersion, RestoreResult } from "@/features/project";
import type { CreateServiceRequest, ServiceResponse, UpdateServiceRequest } from "./types";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getServices = async (projectId: string): Promise<ServiceResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.SERVICES.LIST(projectId));
  return parseResponse(serviceListResponseSchema, data, "GET /services");
};

export const getService = async (projectId: string, id: string): Promise<ServiceResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.SERVICES.GET(projectId, id));
  return parseResponse(serviceResponseSchema, data, "GET /services/:id");
};

export const createService = async (
  projectId: string,
  input: CreateServiceRequest,
): Promise<ServiceResponse> => {
  const payload = createServiceSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.SERVICES.CREATE(projectId), payload);
  return parseResponse(serviceResponseSchema, data, "POST /services");
};

export const updateService = async (
  projectId: string,
  id: string,
  input: UpdateServiceRequest,
): Promise<ServiceResponse> => {
  const payload = updateServiceSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.SERVICES.UPDATE(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(serviceResponseSchema, data, "PATCH /services/:id"), "PATCH /services/:id");
};

// The server picks the copy's free "-copy" name and copies endpoints, functions and variable links.
export const duplicateService = async (projectId: string, id: string): Promise<ServiceResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.SERVICES.DUPLICATE(projectId, id), {});
  return parseResponse(serviceResponseSchema, data, "POST /services/:id/duplicate");
};

export const deleteService = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.SERVICES.DELETE(projectId, id), { params: buildCascadeParams(plan) });
};

export const getServiceCanDelete = async (
  projectId: string,
  id: string,
): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.SERVICES.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /services/:id/can-delete");
};

export const getServiceVersions = async (
  projectId: string,
  id: string,
): Promise<EntityVersion[]> => {
  const { data } = await historyAxios.get<EntityVersion[]>(API_ENDPOINTS.HISTORY.VERSIONS, {
    params: { projectId, entityType: "SERVICE", entityId: id },
  });
  return Array.isArray(data) ? data : [];
};

// history-service, not project-service; appends a REVERTED version, so redo is the same call.
export const restoreServiceVersion = async (
  projectId: string,
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.SERVICES.RESTORE(projectId, id),
    payload,
  );
  return data;
};

