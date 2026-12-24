import { z } from "zod";
import { HTTP_METHODS } from "../utils/constants";
import { urlPathSchema } from "../utils/sanitize-helper";
import { descriptionSchema, nameSchema, optionalIdSchema } from "./common";

export const httpMethodSchema = z.enum(HTTP_METHODS, {
  error: "ERR_ENDPOINT_METHOD_INVALID",
});

export const endpointBodyRefSchema = z.object({
  dataTypeId: optionalIdSchema(),
});

// Loose with optional id/dataType: reads return the full EndpointResponseAssociation row, writes the payload.
export const responseDataTypeSchema = z.looseObject({
  id: z.string().optional(),
  dataTypeId: z.string().min(1, "ERR_CLIENT_RESPONSE_TYPE_REQUIRED").optional(),
  httpStatusCode: z
    .number("ERR_CLIENT_HTTP_STATUS_CODE_INVALID")
    .int("ERR_CLIENT_HTTP_STATUS_CODE_INVALID")
    .min(100, "ERR_CLIENT_HTTP_STATUS_CODE_INVALID")
    .max(599, "ERR_CLIENT_HTTP_STATUS_CODE_INVALID"),
  isArray: z.boolean().optional(),
  isPredefinedDataType: z.boolean().optional(),
  dataType: z.looseObject({ id: z.string(), name: z.string() }).optional(),
});

// One DataType reference per parameter location; the keys are the spec's endpoint field names.
export const endpointParameterDataTypeIdsSchema = z.object({
  queryParamDatatypeId: optionalIdSchema(),
  pathParamDatatypeId: optionalIdSchema(),
  bodyDatatypeId: optionalIdSchema(),
  headerDatatypeId: optionalIdSchema(),
  formDatatypeId: optionalIdSchema(),
});

export const endpointPathSchema = urlPathSchema({
  max: 300,
  requiredCode: "ERR_ENDPOINT_PATH_REQUIRED",
  tooLongCode: "ERR_CLIENT_ENDPOINT_PATH_TOO_LONG",
  missingSlashCode: "ERR_ENDPOINT_PATH_MISSING_LEADING_SLASH",
});

export const createEndpointSchema = endpointParameterDataTypeIdsSchema
  .extend({
    name: nameSchema(100, "ERR_ENDPOINT_NAME_REQUIRED", "ERR_ENDPOINT_NAME_TOO_LONG"),
    method: httpMethodSchema.default("GET"),
    path: endpointPathSchema,
    description: descriptionSchema(),
    responseBody: endpointBodyRefSchema.optional(),
    responseDataTypes: z.array(responseDataTypeSchema).optional(),
    // Closed to every caller, a connection or not: the deny-all marker (spec 13.0.0).
    denyAll: z.boolean().optional(),
  })
  .strict();

// null clears a parameter type: PATCH keeps every field it does not receive.
const clearableIdSchema = () => z.string().nullable().optional();

// method re-declared: zod 4 keeps .default("GET") through .partial(), silently resetting it (colinhacks/zod#4799).
export const updateEndpointSchema = createEndpointSchema.partial().extend({
  method: httpMethodSchema.optional(),
  queryParamDatatypeId: clearableIdSchema(),
  pathParamDatatypeId: clearableIdSchema(),
  bodyDatatypeId: clearableIdSchema(),
  headerDatatypeId: clearableIdSchema(),
  formDatatypeId: clearableIdSchema(),
});

export type EndpointBodyRef = z.infer<typeof endpointBodyRefSchema>;
export type ResponseDataType = z.infer<typeof responseDataTypeSchema>;
export type EndpointParameterDataTypeIds = z.infer<
  typeof endpointParameterDataTypeIdsSchema
>;
export type CreateEndpointRequest = z.infer<typeof createEndpointSchema>;
export type UpdateEndpointRequest = z.infer<typeof updateEndpointSchema>;

// Loose for the reason given in project.ts.
export const endpointResponseSchema = z.looseObject({
  id: z.string(),
  serviceId: z.string(),
  name: z.string(),
  method: httpMethodSchema,
  path: z.string(),
  description: z.string().nullish(),
  responseBody: endpointBodyRefSchema.optional(),
  responseDataTypes: z.array(responseDataTypeSchema).optional(),
  queryParamDatatypeId: z.string().nullish(),
  pathParamDatatypeId: z.string().nullish(),
  bodyDatatypeId: z.string().nullish(),
  headerDatatypeId: z.string().nullish(),
  formDatatypeId: z.string().nullish(),
  denyAll: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const endpointListResponseSchema = z.array(endpointResponseSchema);
