import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import {
  createEventSchema,
  eventListResponseSchema,
  eventResponseSchema,
  updateEventSchema,
  type CreateEventRequest,
  type UpdateEventRequest,
} from "@core/schemas/event";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import { assertSaveApplied } from "@/api/checkSaved";
import { parseResponse } from "@/api/parseResponse";
import type { EventResponse } from "./types";
import { buildCascadeParams } from "@/utils/deletePlan";

export const getEvents = async (projectId: string): Promise<EventResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.EVENTS.LIST(projectId));
  return parseResponse(eventListResponseSchema, data, "GET /events");
};

export const getEvent = async (projectId: string, id: string): Promise<EventResponse> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.EVENTS.GET(projectId, id));
  return parseResponse(eventResponseSchema, data, "GET /events/:id");
};

export const getEventCanDelete = async (
  projectId: string,
  id: string,
): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.EVENTS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /events/:id/can-delete");
};

export const createEvent = async (
  projectId: string,
  input: CreateEventRequest,
): Promise<EventResponse> => {
  const payload = createEventSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.EVENTS.CREATE(projectId), payload);
  return parseResponse(eventResponseSchema, data, "POST /events");
};

export const updateEvent = async (
  projectId: string,
  id: string,
  input: UpdateEventRequest,
): Promise<EventResponse> => {
  const payload = updateEventSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.EVENTS.UPDATE(projectId, id), payload);
  return assertSaveApplied(payload, parseResponse(eventResponseSchema, data, "PATCH /events/:id"), "PATCH /events/:id");
};

export const deleteEvent = async (projectId: string, id: string, plan?: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.EVENTS.DELETE(projectId, id), { params: buildCascadeParams(plan) });
};

