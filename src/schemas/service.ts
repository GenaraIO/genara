import { z } from "zod";
import { urlPathSchema } from "../utils/sanitize-helper";
import { descriptionSchema, nameSchema } from "./common";


// Optional route prefix like `/api/catalog`; mirrors the backend endpoint-path validation.
export const serviceBaseUrlSchema = urlPathSchema({
  max: 200,
  requiredCode: "ERR_SERVICE_BASE_URL_INVALID",
  tooLongCode: "ERR_SERVICE_BASE_URL_TOO_LONG",
  missingSlashCode: "ERR_SERVICE_BASE_URL_MISSING_LEADING_SLASH",
  invalidCode: "ERR_SERVICE_BASE_URL_INVALID",
});

const serviceBaseFields = {
  name: nameSchema(100, "ERR_SERVICE_NAME_REQUIRED", "ERR_SERVICE_NAME_TOO_LONG"),
  description: descriptionSchema(),
  baseUrl: serviceBaseUrlSchema.optional(),
};

export const createServiceSchema = z
  .object({
    ...serviceBaseFields,
  })
  .strict();

// null clears the base URL: PATCH keeps every field it does not receive.
export const updateServiceSchema = z
  .object(serviceBaseFields)
  .partial()
  .extend({ baseUrl: serviceBaseUrlSchema.nullable().optional() })
  .strict();

export type CreateServiceRequest = z.infer<typeof createServiceSchema>;
export type UpdateServiceRequest = z.infer<typeof updateServiceSchema>;

// Loose for the reason given in project.ts.
export const serviceResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  baseUrl: z.string().nullish(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const serviceListResponseSchema = z.array(serviceResponseSchema);
