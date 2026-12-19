import { projectAxios } from "@/api/client";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  externalToolBodySchema,
  externalToolResponseSchema,
  toolGrantBodySchema,
  type ExternalToolBody,
  type ExternalToolResponse,
} from "@core/schemas/external-tool";

export const getExternalTools = async (projectId: string): Promise<ExternalToolResponse[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.EXTERNAL_TOOLS.LIST(projectId));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(externalToolResponseSchema, row, "GET /external-tools"));
};

export const createExternalTool = async (projectId: string, input: ExternalToolBody): Promise<ExternalToolResponse> => {
  const { data } = await projectAxios.post<unknown>(API_ENDPOINTS.EXTERNAL_TOOLS.LIST(projectId), externalToolBodySchema.parse(input));
  return parseResponse(externalToolResponseSchema, data, "POST /external-tools");
};

export const deleteExternalTool = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.EXTERNAL_TOOLS.ITEM(projectId, id));
};

export const updateExternalTool = async (projectId: string, id: string, input: Partial<ExternalToolBody>): Promise<ExternalToolResponse> => {
  const payload = externalToolBodySchema.partial().parse(input);
  const { data } = await projectAxios.patch<unknown>(API_ENDPOINTS.EXTERNAL_TOOLS.ITEM(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(externalToolResponseSchema, data, "PATCH /external-tools/:id"), "PATCH /external-tools/:id");
};

export const grantToolAccess = async (projectId: string, id: string, serviceId: string, endpointKey?: string): Promise<void> => {
  await projectAxios.post(API_ENDPOINTS.EXTERNAL_TOOLS.LINKS(projectId, id), toolGrantBodySchema.parse({ serviceId, endpointKey }));
};

export const withdrawToolAccess = async (projectId: string, id: string, serviceId: string, endpointKey?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.EXTERNAL_TOOLS.LINK(projectId, id, serviceId), { params: endpointKey ? { endpointKey } : undefined });
};
