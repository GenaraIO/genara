import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import {
  collectionBodySchema,
  collectionResponseSchema,
  createCollectionRequestSchema,
  type CollectionBody,
  type CollectionResponse,
  type CreateCollectionRequest,
} from "@core/schemas/collection";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getCollections = async (projectId: string): Promise<CollectionResponse[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.COLLECTIONS.LIST(projectId));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(collectionResponseSchema, row, "GET /collections"));
};

export const createCollection = async (projectId: string, input: CreateCollectionRequest): Promise<CollectionResponse> => {
  const { data } = await projectAxios.post<unknown>(API_ENDPOINTS.COLLECTIONS.LIST(projectId), createCollectionRequestSchema.parse(input));
  return parseResponse(collectionResponseSchema, data, "POST /collections");
};

export const replaceCollection = async (projectId: string, id: string, input: CollectionBody): Promise<CollectionResponse> => {
  const { data } = await projectAxios.put<unknown>(API_ENDPOINTS.COLLECTIONS.ITEM(projectId, id), collectionBodySchema.parse(input));
  return parseResponse(collectionResponseSchema, data, "PUT /collections");
};

export const deleteCollection = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.COLLECTIONS.ITEM(projectId, id), { params: buildCascadeParams(plan) });
};

export const getCollectionCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.COLLECTIONS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /collections/:id/can-delete");
};
