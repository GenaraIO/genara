import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  connectionResultSchema,
  connectionsResponseSchema,
  createConnectionSchema,
  setManyConnectionsSchema,
  setManyResultSchema,
  type ConnectionResponse,
  type CreateConnectionRequest,
  type SetManyConnectionsRequest,
} from "@core/schemas/connection";
import { serviceDependenciesSchema, type ServiceDependency } from "@core/schemas/flow";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { buildCascadeParams } from "@/utils/deletePlan";
import type { z } from "zod";

export type ConnectionFilter = { of?: string; flow?: string; unflowed?: boolean };
export type SetManyResult = z.infer<typeof setManyResultSchema>;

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

/** Every change of one save, all or none; with the plan of a refusal, what is deleted also leaves the flows that draw it. */
export const setManyConnections = async (projectId: string, input: SetManyConnectionsRequest, plan?: string): Promise<SetManyResult> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.CONNECTIONS.SET_MANY(projectId), setManyConnectionsSchema.parse(input), { params: buildCascadeParams(plan) });
  return parseResponse(setManyResultSchema, data, "POST /connections/set-many");
};

export const getServiceDependencies = async (projectId: string): Promise<ServiceDependency[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.CONNECTIONS.SERVICE_DEPENDENCIES(projectId));
  return parseResponse(serviceDependenciesSchema, data, "GET /connections/service-dependencies");
};
