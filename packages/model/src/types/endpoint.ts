import { z } from "zod";
import {
  namePattern,
  idPattern,
  pathPattern,
} from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  idType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export enum Method {
  GET = "GET",
  POST = "POST",
  PUT = "PUT",
  PATCH = "PATCH",
  DELETE = "DELETE",
  OPTIONS = "OPTIONS",
  HEAD = "HEAD",
}

export const EndpointSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  name: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  method: z.ZodEnum<typeof Method>;
  path: z.ZodString;
  serviceId: z.ZodString;
  queryParamDatatypeId: z.ZodOptional<z.ZodString>;
  pathParamDatatypeId: z.ZodOptional<z.ZodString>;
  bodyDatatypeId: z.ZodOptional<z.ZodString>;
  headerDatatypeId: z.ZodOptional<z.ZodString>;
  formDatatypeId: z.ZodOptional<z.ZodString>;
  denyAll: z.ZodOptional<z.ZodBoolean>;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .trim()
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
  method: z.enum(Method),
  path: z
    .string()
    .min(1, "Path is required")
    .max(200, "Path must be less than 200 characters")
    .trim()
    .regex(pathPattern, "Path must be a valid URL path starting with /"),
  serviceId: z
    .string()
    .min(1, "Service ID is required")
    .max(100, "Service ID must be less than 100 characters")
    .trim()
    .regex(idPattern, "Invalid service ID format"),
  queryParamDatatypeId: idType.optional(),
  pathParamDatatypeId: idType.optional(),
  bodyDatatypeId: idType.optional(),
  headerDatatypeId: idType.optional(),
  formDatatypeId: idType.optional(),
  // The deny-all marker (13.0.0, was an AUTHENTICATED entry with allowed false): the endpoint is protected and only its
  // connections let a caller in. Without the marker and without a caller connection an endpoint is public.
  denyAll: z.boolean().optional(),
});

export type Endpoint = z.infer<typeof EndpointSchema>;

// Logical location of a group of endpoint parameters.
// Each location maps to a single datatype-id field on the endpoint,
// whose fields describe the parameters carried at that location.
export enum ParameterLocation {
  Query = "query",
  Path = "path",
  Body = "body",
  Header = "header",
  Form = "form",
}

// The endpoint fields that hold a parameter datatype id.
export type ParameterDataTypeField =
  | "queryParamDatatypeId"
  | "pathParamDatatypeId"
  | "bodyDatatypeId"
  | "headerDatatypeId"
  | "formDatatypeId";

// Mapping from a parameter location to the endpoint field holding its datatype id.
export const parameterLocationFields: Record<
  ParameterLocation,
  ParameterDataTypeField
> = {
  [ParameterLocation.Query]: "queryParamDatatypeId",
  [ParameterLocation.Path]: "pathParamDatatypeId",
  [ParameterLocation.Body]: "bodyDatatypeId",
  [ParameterLocation.Header]: "headerDatatypeId",
  [ParameterLocation.Form]: "formDatatypeId",
};
