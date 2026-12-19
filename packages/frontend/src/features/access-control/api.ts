import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { parseResponse } from "@/api/parseResponse";
import {
  accessEntrySchema,
  accessMatrixResponseSchema,
  bulkAccessResponseSchema,
  type AccessActorType,
  type AccessEntry,
  type AccessMatrixResponse,
} from "@core/schemas/access-control";

export const getAccessMatrix = async (projectId: string): Promise<AccessMatrixResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ACCESS_CONTROL.MATRIX(projectId));
  return parseResponse(accessMatrixResponseSchema, data, "GET /access-control/matrix");
};

export const upsertAccessEntry = async (
  projectId: string,
  input: { endpointId: string; actorType: AccessActorType; actorRef: string; allowed: boolean },
): Promise<AccessEntry> => {
  const { data } = await projectAxios.put(
    API_ENDPOINTS.ACCESS_CONTROL.UPSERT_ENTRY(projectId),
    input,
  );
  return parseResponse(accessEntrySchema, data, "PUT /access-control/entries");
};

export const bulkSetAccess = async (
  projectId: string,
  input: { endpointIds: string[]; actorType: AccessActorType; actorRef: string; allowed: boolean },
): Promise<{ updated: number }> => {
  const { data } = await projectAxios.put(API_ENDPOINTS.ACCESS_CONTROL.BULK_ENTRIES(projectId), input);
  return parseResponse(bulkAccessResponseSchema, data, "PUT /access-control/entries/bulk");
};

export const deleteAccessEntry = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.ACCESS_CONTROL.DELETE_ENTRY(projectId, id));
};
