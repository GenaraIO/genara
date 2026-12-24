import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  bulkConnectionSchema,
  bulkResultSchema,
  connectionResultSchema,
  connectionsResponseSchema,
  createConnectionSchema,
  type BulkConnectionRequest,
  type ConnectionResponse,
  type CreateConnectionRequest,
} from "@core/schemas/connection";
import { serviceDependenciesSchema, type ServiceDependency } from "@core/schemas/flow";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { buildCascadeParams } from "@/utils/deletePlan";
import type { z } from "zod";

export type ConnectionFilter = { of?: string; flow?: string; unflowed?: boolean };
export type BulkResult = z.infer<typeof bulkResultSchema>;

export const getConnections = async (projectId: string, filter: ConnectionFilter = {}): Promise<ConnectionResponse[]> => {
  const params = {
    ...(filter.of ? { of: filter.of } : {}),
    ...(filter.flow ? { flow: filter.flow } : {}),
    ...(filter.unflowed ? { unflowed: "true" } : {}),
  };
  const { data } = await projectAxios.get(API_ENDPOINTS.CONNECTIONS.LIST(projectId), { params });
  return parseResponse(connectionsResponseSchema, data, "GET /connections");
};

/** Creates the connection or finds the one that is there; `created` says which. */
export const createConnection = async (
  projectId: string,
  input: CreateConnectionRequest,
): Promise<{ connection: ConnectionResponse; created: boolean }> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.CONNECTIONS.LIST(projectId), createConnectionSchema.parse(input));
  return parseResponse(connectionResultSchema, data, "POST /connections");
};

export const getConnectionCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.CONNECTIONS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /connections/:id/can-delete");
};

/** With the plan of the check, the connection is also taken out of the flows that draw it. */
export const deleteConnection = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.CONNECTIONS.ITEM(projectId, id), { params: buildCascadeParams(plan) });
};

export const grantAll = async (projectId: string, input: BulkConnectionRequest): Promise<BulkResult> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.CONNECTIONS.GRANT_ALL(projectId), bulkConnectionSchema.parse(input));
  return parseResponse(bulkResultSchema, data, "POST /connections/grant-all");
};

export const revokeAll = async (
  projectId: string,
  input: Pick<BulkConnectionRequest, "from" | "serviceId">,
  plan?: string,
): Promise<BulkResult> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.CONNECTIONS.REVOKE_ALL(projectId), { from: input.from, serviceId: input.serviceId }, { params: buildCascadeParams(plan) });
  return parseResponse(bulkResultSchema, data, "POST /connections/revoke-all");
};

export const getServiceDependencies = async (projectId: string): Promise<ServiceDependency[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.CONNECTIONS.SERVICE_DEPENDENCIES(projectId));
  return parseResponse(serviceDependenciesSchema, data, "GET /connections/service-dependencies");
};
