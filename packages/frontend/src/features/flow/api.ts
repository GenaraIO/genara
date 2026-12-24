import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import {
  createFlowSchema,
  flowCanvasResultSchema,
  flowPaletteSchema,
  flowResponseSchema,
  flowStateResponseSchema,
  flowsResponseSchema,
  updateFlowSchema,
  type CreateFlowRequest,
  type FlowPalette,
  type FlowResponse,
  type UpdateFlowRequest,
} from "@core/schemas/flow";
import { base64ToBytes } from "./base64";
import type { FlowCanvasBody } from "./doc";

export const getFlows = async (projectId: string): Promise<FlowResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FLOWS.LIST(projectId));
  return parseResponse(flowsResponseSchema, data, "GET /flows");
};

export const getFlowState = async (projectId: string, id: string): Promise<Uint8Array> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FLOWS.STATE(projectId, id));
  const parsed = parseResponse(flowStateResponseSchema, data, "GET /flows/:id/state");
  return base64ToBytes(parsed.state);
};

/** Saves the canvas; the server creates the connections its new edges stand for and says how many. */
export const saveFlowCanvas = async (projectId: string, id: string, canvas: FlowCanvasBody): Promise<{ createdConnections: number }> => {
  const { data } = await projectAxios.put(API_ENDPOINTS.FLOWS.CANVAS(projectId, id), canvas);
  return parseResponse(flowCanvasResultSchema, data, "PUT /flows/:id/canvas");
};

export const createFlow = async (projectId: string, input: CreateFlowRequest): Promise<FlowResponse> => {
  const payload = createFlowSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.FLOWS.LIST(projectId), payload);
  return parseResponse(flowResponseSchema, data, "POST /flows");
};

export const updateFlow = async (projectId: string, id: string, input: UpdateFlowRequest): Promise<FlowResponse> => {
  const payload = updateFlowSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.FLOWS.ITEM(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(flowResponseSchema, data, "PATCH /flows/:id"), "PATCH /flows/:id");
};

/** The flow goes, its connections stay: access is the graph's, not the flow's. */
export const deleteFlow = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.FLOWS.ITEM(projectId, id));
};

/** Places every node anew, caller left of callee. */
export const layoutFlow = async (projectId: string, id: string): Promise<FlowResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.FLOWS.LAYOUT(projectId, id));
  return parseResponse(flowResponseSchema, data, "POST /flows/:id/layout");
};

export const getFlowPalette = async (projectId: string): Promise<FlowPalette> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.FLOWS.PALETTE(projectId));
  return parseResponse(flowPaletteSchema, data, "GET /flows/palette");
};
