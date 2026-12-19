import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import {
  resourceBodySchema,
  resourceResponseSchema,
  type ResourceBody,
  type ResourceKind,
  type ResourceResponse,
} from "@core/schemas/resource";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getResources = async (projectId: string, kind: ResourceKind): Promise<ResourceResponse[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.RESOURCES.LIST(projectId, kind));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(resourceResponseSchema, row, `GET /${kind}`));
};

export const createResource = async (projectId: string, kind: ResourceKind, input: ResourceBody): Promise<ResourceResponse> => {
  const { data } = await projectAxios.post<unknown>(API_ENDPOINTS.RESOURCES.LIST(projectId, kind), resourceBodySchema.parse(input));
  return parseResponse(resourceResponseSchema, data, `POST /${kind}`);
};

export const updateResource = async (projectId: string, kind: ResourceKind, id: string, input: ResourceBody): Promise<ResourceResponse> => {
  const { data } = await projectAxios.patch<unknown>(API_ENDPOINTS.RESOURCES.ITEM(projectId, kind, id), resourceBodySchema.parse(input));
  return parseResponse(resourceResponseSchema, data, `PATCH /${kind}/:id`);
};

export const deleteResource = async (projectId: string, kind: ResourceKind, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.RESOURCES.ITEM(projectId, kind, id), { params: buildCascadeParams(plan) });
};

export const getResourceCanDelete = async (projectId: string, kind: ResourceKind, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.RESOURCES.CAN_DELETE(projectId, kind, id));
  return parseResponse(canDeleteResultSchema, data, "GET /databases/:id/can-delete");
};
