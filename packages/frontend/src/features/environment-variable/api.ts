import { historyAxios, projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { parseResponse } from "@/api/parseResponse";
import { restoreVersionSchema } from "@core/schemas/common";
import type { RestoreResult } from "@/features/project";
import {
  createEnvironmentVariableSchema,
  environmentVariableListResponseSchema,
  environmentVariableResponseSchema,
  importEnvironmentVariablesResponseSchema,
  importEnvironmentVariablesSchema,
  updateEnvironmentVariableSchema,
  type CreateEnvironmentVariableRequest,
  type ImportEnvironmentVariablesRequest,
  type UpdateEnvironmentVariableRequest,
} from "@core/schemas/environment-variable";
import type { EnvironmentVariable, ImportEnvironmentVariablesResult } from "./types";

export const getEnvironmentVariables = async (
  projectId: string,
): Promise<EnvironmentVariable[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ENVIRONMENT_VARIABLES.LIST(projectId));
  return parseResponse(environmentVariableListResponseSchema, data, "GET /variables");
};

export const createEnvironmentVariable = async (
  projectId: string,
  input: CreateEnvironmentVariableRequest,
): Promise<EnvironmentVariable> => {
  const payload = createEnvironmentVariableSchema.parse(input);
  const { data } = await projectAxios.post(
    API_ENDPOINTS.ENVIRONMENT_VARIABLES.CREATE(projectId),
    payload,
  );
  return parseResponse(environmentVariableResponseSchema, data, "POST /variables");
};

export const updateEnvironmentVariable = async (
  projectId: string,
  id: string,
  input: UpdateEnvironmentVariableRequest,
): Promise<EnvironmentVariable> => {
  const payload = updateEnvironmentVariableSchema.parse(input);
  const { data } = await projectAxios.patch(
    API_ENDPOINTS.ENVIRONMENT_VARIABLES.UPDATE(projectId, id),
    payload,
  );
  return parseResponse(environmentVariableResponseSchema, data, "PATCH /variables/:id");
};

export const deleteEnvironmentVariable = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.ENVIRONMENT_VARIABLES.DELETE(projectId, id));
};

export const restoreEnvironmentVariableVersion = async (
  projectId: string,
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.ENVIRONMENT_VARIABLES.RESTORE(projectId, id),
    payload,
  );
  return data;
};

export const importEnvironmentVariables = async (
  projectId: string,
  input: ImportEnvironmentVariablesRequest,
): Promise<ImportEnvironmentVariablesResult> => {
  const payload = importEnvironmentVariablesSchema.parse(input);
  const { data } = await projectAxios.post(
    API_ENDPOINTS.ENVIRONMENT_VARIABLES.IMPORT(projectId),
    payload,
  );
  return parseResponse(importEnvironmentVariablesResponseSchema, data, "POST /variables/import");
};

