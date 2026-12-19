import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  enumBodySchema,
  enumResponseSchema,
  type EnumBody,
  type EnumResponse,
} from "@core/schemas/enum";

export const getEnums = async (projectId: string): Promise<EnumResponse[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.ENUMS.LIST(projectId));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(enumResponseSchema, row, "GET /enums"));
};

export const createEnum = async (projectId: string, input: EnumBody): Promise<EnumResponse> => {
  const { data } = await projectAxios.post<unknown>(
    API_ENDPOINTS.ENUMS.LIST(projectId),
    enumBodySchema.parse(input),
  );
  return parseResponse(enumResponseSchema, data, "POST /enums");
};

export const updateEnum = async (
  projectId: string,
  id: string,
  input: EnumBody,
): Promise<EnumResponse> => {
  const { data } = await projectAxios.patch<unknown>(
    API_ENDPOINTS.ENUMS.ITEM(projectId, id),
    enumBodySchema.parse(input),
  );
  return parseResponse(enumResponseSchema, data, "PATCH /enums");
};

export const deleteEnum = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.ENUMS.ITEM(projectId, id));
};

