import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import {
  createWorkflowSchema,
  serviceDependenciesSchema,
  updateWorkflowSchema,
  workflowPaletteSchema,
  workflowResponseSchema,
  workflowStateResponseSchema,
  workflowsResponseSchema,
  type CreateWorkflowRequest,
  type ServiceDependency,
  type UpdateWorkflowRequest,
  type WorkflowPalette,
  type WorkflowResponse,
} from "@core/schemas/workflow";
import { base64ToBytes } from "./base64";
import type { WorkflowCanvas } from "./doc";

export const getWorkflows = async (projectId: string): Promise<WorkflowResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.WORKFLOWS.LIST(projectId));
  return parseResponse(workflowsResponseSchema, data, "GET /workflows");
};

export const getWorkflowState = async (projectId: string, id: string): Promise<Uint8Array> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.WORKFLOWS.STATE(projectId, id));
  const parsed = parseResponse(workflowStateResponseSchema, data, "GET /workflows/:id/state");
  return base64ToBytes(parsed.state);
};

export const saveWorkflowCanvas = async (projectId: string, id: string, canvas: WorkflowCanvas): Promise<void> => {
  await projectAxios.put(API_ENDPOINTS.WORKFLOWS.CANVAS(projectId, id), canvas);
};

export const createWorkflow = async (
  projectId: string,
  input: CreateWorkflowRequest,
): Promise<WorkflowResponse> => {
  const payload = createWorkflowSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.WORKFLOWS.CREATE(projectId), payload);
  return parseResponse(workflowResponseSchema, data, "POST /workflows");
};

export const updateWorkflow = async (
  projectId: string,
  id: string,
  input: UpdateWorkflowRequest,
): Promise<WorkflowResponse> => {
  const payload = updateWorkflowSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.WORKFLOWS.UPDATE(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(workflowResponseSchema, data, "PATCH /workflows/:id"), "PATCH /workflows/:id");
};

export const deleteWorkflow = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.WORKFLOWS.DELETE(projectId, id));
};

export const getWorkflowPalette = async (projectId: string): Promise<WorkflowPalette> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.WORKFLOWS.PALETTE(projectId));
  return parseResponse(workflowPaletteSchema, data, "GET /workflows/palette");
};

export const getServiceDependencies = async (projectId: string): Promise<ServiceDependency[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.WORKFLOWS.SERVICE_DEPENDENCIES(projectId));
  return parseResponse(serviceDependenciesSchema, data, "GET /workflows/service-dependencies");
};

