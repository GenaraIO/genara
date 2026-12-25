import { projectAxios } from "@/api/client";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  actorResponseSchema,
  actorsResponseSchema,
  createActorSchema,
  updateActorSchema,
  type ActorResponse,
  type CreateActorRequest,
  type UpdateActorRequest,
} from "@core/schemas/connection";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { buildCascadeParams } from "@/utils/deletePlan";

/** Every actor; World and Signed in come with every project. */
export const getActors = async (projectId: string): Promise<ActorResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ACTORS.LIST(projectId));
  return parseResponse(actorsResponseSchema, data, "GET /actors");
};

export const createActor = async (projectId: string, input: CreateActorRequest): Promise<ActorResponse> => {
  const { data } = await projectAxios.post(API_ENDPOINTS.ACTORS.LIST(projectId), createActorSchema.parse(input));
  return parseResponse(actorResponseSchema, data, "POST /actors");
};

export const updateActor = async (projectId: string, id: string, input: UpdateActorRequest): Promise<ActorResponse> => {
  const payload = updateActorSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.ACTORS.ITEM(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(actorResponseSchema, data, "PATCH /actors/:id"), "PATCH /actors/:id");
};

export const getActorCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.ACTORS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /actors/:id/can-delete");
};

export const deleteActor = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.ACTORS.ITEM(projectId, id), { params: buildCascadeParams(plan) });
};
