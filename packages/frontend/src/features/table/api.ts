import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import {
  createTableRequestSchema,
  tableBodySchema,
  tableDesignDraftSchema,
  tableDesignHintSchema,
  tableResponseSchema,
  type CreateTableRequest,
  type TableBody,
  type TableDesignDraft,
  type TableDesignHint,
  type TableResponse,
} from "@core/schemas/table";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getTables = async (projectId: string): Promise<TableResponse[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.TABLES.LIST(projectId));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(tableResponseSchema, row, "GET /tables"));
};

export const getTableDesignHints = async (projectId: string): Promise<TableDesignHint[]> => {
  const { data } = await projectAxios.get<unknown[]>(API_ENDPOINTS.TABLES.DESIGN_HINTS(projectId));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(tableDesignHintSchema, row, "GET /tables/design-hints"));
};

export const checkTableDesignHints = async (projectId: string, draft: TableDesignDraft): Promise<TableDesignHint[]> => {
  const { data } = await projectAxios.post<unknown[]>(API_ENDPOINTS.TABLES.DESIGN_HINTS(projectId), tableDesignDraftSchema.parse(draft));
  if (!Array.isArray(data)) return [];
  return data.map((row) => parseResponse(tableDesignHintSchema, row, "POST /tables/design-hints"));
};

export const createTable = async (projectId: string, input: CreateTableRequest): Promise<TableResponse> => {
  const { data } = await projectAxios.post<unknown>(API_ENDPOINTS.TABLES.LIST(projectId), createTableRequestSchema.parse(input));
  return parseResponse(tableResponseSchema, data, "POST /tables");
};

export const replaceTable = async (projectId: string, id: string, input: TableBody): Promise<TableResponse> => {
  // PUT leaves out what is not sent, so a cleared column description goes as null.
  const body = tableBodySchema.parse(input);
  const columns = body.columns.map((column) => ({ ...column, description: column.description ?? null }));
  const { data } = await projectAxios.put<unknown>(API_ENDPOINTS.TABLES.ITEM(projectId, id), { ...body, columns });
  return parseResponse(tableResponseSchema, data, "PUT /tables");
};

export const deleteTable = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.TABLES.ITEM(projectId, id), { params: buildCascadeParams(plan) });
};

export const getTableCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.TABLES.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /tables/:id/can-delete");
};
