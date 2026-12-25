import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { connectionsResponseSchema, type ConnectionResponse } from "@core/schemas/connection";
import { flowPaletteSchema, type FlowPalette } from "@core/schemas/flow";
import { API_ENDPOINTS } from "@core/utils/constants";

export type ConnectionFilter = { of?: string; flow?: string; unflowed?: boolean };

export const getConnections = async (projectId: string, filter: ConnectionFilter = {}): Promise<ConnectionResponse[]> => {
  const params = {
    ...(filter.of ? { of: filter.of } : {}),
    ...(filter.flow ? { flow: filter.flow } : {}),
    ...(filter.unflowed ? { unflowed: "true" } : {}),
  };
  const { data } = await projectAxios.get(API_ENDPOINTS.CONNECTIONS.LIST(projectId), { params });
  return parseResponse(connectionsResponseSchema, data, "GET /connections");
};

/** Every element of the project, by kind. */
export const getFlowPalette = async (projectId: string): Promise<FlowPalette> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FLOWS.PALETTE(projectId));
  return parseResponse(flowPaletteSchema, data, "GET /flows/palette");
};
