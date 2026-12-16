import { z } from "zod";
import { descriptionSchema, nameSchema } from "./common";

export const createEventSchema = z
  .object({
    name: nameSchema(100, "ERR_EVENT_NAME_REQUIRED", "ERR_EVENT_NAME_TOO_LONG"),
    description: descriptionSchema(),
    payloadDataTypeId: z.string("ERR_CLIENT_RESPONSE_TYPE_REQUIRED"),
  })
  .strict();

export const updateEventSchema = z
  .object({
    name: nameSchema(100, "ERR_EVENT_NAME_REQUIRED", "ERR_EVENT_NAME_TOO_LONG").optional(),
    description: descriptionSchema(),
    payloadDataTypeId: z.string().optional(),
  })
  .strict();

export type CreateEventRequest = z.infer<typeof createEventSchema>;
export type UpdateEventRequest = z.infer<typeof updateEventSchema>;

export const eventResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  payloadDataTypeId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const eventListResponseSchema = z.array(eventResponseSchema);
