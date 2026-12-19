import { historyAxios, projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createEndpointSchema,
  endpointListResponseSchema,
  endpointResponseSchema,
  updateEndpointSchema,
} from "@core/schemas/endpoint";
import { workflowsResponseSchema, type WorkflowResponse } from "@core/schemas/workflow";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import { restoreVersionSchema } from "@core/schemas/common";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import type { EntityVersion, RestoreResult } from "@/features/project";
import type { CreateEndpointRequest, EndpointResponse, UpdateEndpointRequest } from "./types";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getEndpoints = async (
  projectId: string,
  serviceId: string,
): Promise<EndpointResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ENDPOINTS.LIST(projectId, serviceId));
  return parseResponse(endpointListResponseSchema, data, "GET /endpoints");
};

export const getEndpoint = async (
  projectId: string,
  serviceId: string,
  id: string,
): Promise<EndpointResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ENDPOINTS.GET(projectId, serviceId, id));
  return parseResponse(endpointResponseSchema, data, "GET /endpoints/:id");
};

export const createEndpoint = async (
  projectId: string,
  serviceId: string,
  input: CreateEndpointRequest,
): Promise<EndpointResponse> => {
  const payload = createEndpointSchema.parse(input);
  const { data } = await projectAxios.post(
    API_ENDPOINTS.ENDPOINTS.CREATE(projectId, serviceId),
    payload,
  );
  return parseResponse(endpointResponseSchema, data, "POST /endpoints");
};

export const updateEndpoint = async (
  projectId: string,
  serviceId: string,
  id: string,
  input: UpdateEndpointRequest,
): Promise<EndpointResponse> => {
  const payload = updateEndpointSchema.parse(input);
  const { data } = await projectAxios.patch(
    API_ENDPOINTS.ENDPOINTS.UPDATE(projectId, serviceId, id),
    payload,
  );
  return assertSaveApplied(payload, parseResponse(endpointResponseSchema, data, "PATCH /endpoints/:id"), "PATCH /endpoints/:id");
};

export const deleteEndpoint = async (
  projectId: string,
  serviceId: string,
  id: string,
  plan?: string,
): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.ENDPOINTS.DELETE(projectId, serviceId, id), { params: buildCascadeParams(plan) });
};

export const getEndpointCanDelete = async (
  projectId: string,
  serviceId: string,
  id: string,
): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(
    API_ENDPOINTS.ENDPOINTS.CAN_DELETE(projectId, serviceId, id),
  );
  return parseResponse(canDeleteResultSchema, data, "GET /endpoints/:id/can-delete");
};

export const getEndpointLineage = async (
  projectId: string,
  serviceId: string,
  id: string,
): Promise<WorkflowResponse[]> => {
  const { data } = await projectAxios.get(
    API_ENDPOINTS.ENDPOINTS.LINEAGE(projectId, serviceId, id),
  );
  return parseResponse(workflowsResponseSchema, data, "GET /endpoints/:id/lineage");
};

// History is keyed by the endpoint id alone, so no serviceId is needed here.
export const getEndpointVersions = async (
  projectId: string,
  id: string,
): Promise<EntityVersion[]> => {
  const { data } = await historyAxios.get<EntityVersion[]>(API_ENDPOINTS.HISTORY.VERSIONS, {
    params: { projectId, entityType: "ENDPOINT", entityId: id },
  });
  return Array.isArray(data) ? data : [];
};

// history-service, not project-service; appends a REVERTED version, so redo is the same call.
export const restoreEndpointVersion = async (
  projectId: string,
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.ENDPOINTS.RESTORE(projectId, id),
    payload,
  );
  return data;
};
