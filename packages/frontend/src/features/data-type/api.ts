import { historyAxios, projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createDataTypeRequestSchema,
  dataTypeReferencesResponseSchema,
  dataTypeResponseSchema,
  updateDataTypeSchema,
  type CreateDataTypeRequest,
  type DataTypeResponse,
  type UpdateDataTypeRequest,
} from "@core/schemas/data-type";
import { parseResponse } from "@/api/parseResponse";
import { restoreVersionSchema } from "@core/schemas/common";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { EntityVersion, RestoreResult } from "@/features/project";
import { getPluginCatalog } from "@/features/plugin/api";
import { hasPluginIds, pathOf, pinOf } from "@/features/plugin/pluginIds";
import { buildCascadeParams } from "@/utils/deletePlan";

// The backend names a plugin by its pin; the UI by its path. A catalog not read yet is read here, once, so no pin stays unnamed.
const learnPluginIds = async (named: boolean): Promise<void> => {
  if (named && !hasPluginIds()) await getPluginCatalog().catch(() => undefined);
};

// Toward the backend a plugin is named by its pin.
const pinPluginIds = <T extends { declaration?: any; fields?: any[] }>(payload: T): T => ({
  ...payload,
  ...(payload.declaration?.kind === "plugin" ? { declaration: { ...payload.declaration, pluginId: pinOf(payload.declaration.pluginId) } } : {}),
  ...(payload.fields ? { fields: payload.fields.map((field) => (field.typePlugin ? { ...field, typePlugin: pinOf(field.typePlugin) } : field)) } : {}),
});

const mapDataType = (raw: any, customTypeNames: Map<string, string>): DataTypeResponse => ({
  id: raw.id,
  projectId: raw.projectId,
  name: raw.name,
  description: raw.description ?? undefined,
  declarationStyle: raw.declarationStyle ?? undefined,
  declarationStylePlugin: raw.declarationStylePlugin ? pathOf(raw.declarationStylePlugin) : undefined,
  fields: Array.isArray(raw.fields)
    ? raw.fields.map((field: any) => ({
        name: field.name,
        type: field.isPredefinedDataType
          ? (field.dataTypeId?.toLowerCase() ?? "")
          : (customTypeNames.get(field.dataTypeId) ?? ""),
        isRequired: field.isRequired ?? false,
        ...(field.isNullable ? { isNullable: true } : {}),
        isArray: field.isArray ?? false,
        isReference: !field.isPredefinedDataType,
        typePlugin: field.dataTypePlugin ? pathOf(field.dataTypePlugin) : undefined,
        description: field.description ?? undefined,
        enumId: field.enumId ?? undefined,
        enumValues: field.enumValues ?? undefined,
        ...(field.constraints ? { constraints: field.constraints } : {}),
        ...(field.ruleSetId ? { ruleSetId: field.ruleSetId } : {}),
      }))
    : [],
  ...(Array.isArray(raw.baseTypeIds) ? { baseTypeIds: raw.baseTypeIds } : {}),
  createdAt: raw.createdAt,
  updatedAt: raw.updatedAt,
});

export const getDataTypes = async (projectId: string): Promise<DataTypeResponse[]> => {
  const { data } = await projectAxios.get<any[]>(API_ENDPOINTS.DATA_TYPES.LIST(projectId));
  if (!Array.isArray(data)) return [];
  await learnPluginIds(data.some((d) => d.declarationStylePlugin || d.fields?.some((field: any) => field.dataTypePlugin)));

  const customTypeNames = new Map<string, string>(data.map((d) => [d.id, d.name]));
  // Validated after the mapping: the wire shape is the raw field rows, not this type.
  return data.map((d) =>
    parseResponse(dataTypeResponseSchema, mapDataType(d, customTypeNames), "GET /data-types"),
  );
};

// A single data type's response carries no name for a referenced custom type, unlike the list.
const fetchCustomTypeNames = async (projectId: string): Promise<Map<string, string>> => {
  const { data } = await projectAxios.get<any[]>(API_ENDPOINTS.DATA_TYPES.LIST(projectId));
  return new Map(Array.isArray(data) ? data.map((d) => [d.id, d.name]) : []);
};

export const getDataTypeReferences = async (
  projectId: string,
): Promise<Record<string, string[]>> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.DATA_TYPES.REFERENCES(projectId));
  if (data === null || data === undefined) return {};
  const usages = parseResponse(dataTypeReferencesResponseSchema, data, "GET /data-types/references");
  return Object.fromEntries(usages.map(({ dataTypeId, usedBy }) => [dataTypeId, usedBy]));
};

export const getDataTypeCanDelete = async (
  projectId: string,
  id: string,
): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.DATA_TYPES.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /data-types/:id/can-delete");
};

export const getDataType = async (projectId: string, id: string): Promise<DataTypeResponse> => {
  const [{ data }, customTypeNames] = await Promise.all([
    projectAxios.get<any>(API_ENDPOINTS.DATA_TYPES.GET(projectId, id)),
    fetchCustomTypeNames(projectId),
  ]);
  await learnPluginIds(Boolean(data.declarationStylePlugin || data.fields?.some((field: any) => field.dataTypePlugin)));
  return parseResponse(
    dataTypeResponseSchema,
    mapDataType(data, customTypeNames),
    "GET /data-types/:id",
  );
};

export const createDataType = async (
  projectId: string,
  input: CreateDataTypeRequest,
): Promise<DataTypeResponse> => {
  const payload = pinPluginIds(createDataTypeRequestSchema.parse(input));
  const [{ data }, customTypeNames] = await Promise.all([
    projectAxios.post<any>(API_ENDPOINTS.DATA_TYPES.CREATE(projectId), payload),
    fetchCustomTypeNames(projectId),
  ]);
  await learnPluginIds(Boolean(data.declarationStylePlugin));
  return parseResponse(
    dataTypeResponseSchema,
    mapDataType(data, customTypeNames),
    "POST /data-types",
  );
};

export const updateDataType = async (
  projectId: string,
  id: string,
  input: UpdateDataTypeRequest,
): Promise<DataTypeResponse> => {
  const payload = pinPluginIds(updateDataTypeSchema.parse(input));
  const [{ data }, customTypeNames] = await Promise.all([
    projectAxios.patch<any>(API_ENDPOINTS.DATA_TYPES.UPDATE(projectId, id), payload),
    fetchCustomTypeNames(projectId),
  ]);
  await learnPluginIds(Boolean(data.declarationStylePlugin));
  return parseResponse(
    dataTypeResponseSchema,
    mapDataType(data, customTypeNames),
    "PATCH /data-types/:id",
  );
};

export const deleteDataType = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.DATA_TYPES.DELETE(projectId, id), { params: buildCascadeParams(plan) });
};

export const getDataTypeVersions = async (
  projectId: string,
  id: string,
): Promise<EntityVersion[]> => {
  const { data } = await historyAxios.get<EntityVersion[]>(API_ENDPOINTS.HISTORY.VERSIONS, {
    params: { projectId, entityType: "DATA_TYPE", entityId: id },
  });
  return Array.isArray(data) ? data : [];
};

// history-service, not project-service: it holds every version and applies the write itself.
export const restoreDataTypeVersion = async (
  projectId: string,
  id: string,
  version: number,
): Promise<RestoreResult> => {
  const payload = restoreVersionSchema.parse({ version });
  const { data } = await historyAxios.post<RestoreResult>(
    API_ENDPOINTS.DATA_TYPES.RESTORE(projectId, id),
    payload,
  );
  return data;
};

