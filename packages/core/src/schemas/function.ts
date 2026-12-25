import { z } from "zod";
import { nameSchema } from "./common";
import { freeTextSchema } from "../utils/sanitize-helper";

// Not optional: a function's description is "" when it has none, as a process's was.
const functionDescription = freeTextSchema(500, "ERR_CLIENT_DESCRIPTION_TOO_LONG");
const functionName = nameSchema(100, "ERR_FUNCTION_NAME_REQUIRED", "ERR_FUNCTION_NAME_TOO_LONG");
// A data type of the project, or null to clear it on an update.
const dataTypeRef = z.string().min(1);

export const createFunctionSchema = z
  .object({
    name: functionName,
    description: functionDescription.optional(),
    serviceId: z.string().min(1),
    inputDataTypeId: dataTypeRef.optional(),
    outputDataTypeId: dataTypeRef.optional(),
  })
  .strict();

export const updateFunctionSchema = z
  .object({
    name: functionName.optional(),
    description: functionDescription.optional(),
    serviceId: z.string().min(1).optional(),
    inputDataTypeId: dataTypeRef.nullable().optional(),
    outputDataTypeId: dataTypeRef.nullable().optional(),
  })
  .strict();

export type CreateFunctionRequest = z.infer<typeof createFunctionSchema>;
export type UpdateFunctionRequest = z.infer<typeof updateFunctionSchema>;

// A function runs on exactly one service and takes and returns a data type of the spec, or nothing (spec 13.0.0).
export const functionResponseSchema = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  serviceId: z.string(),
  name: z.string(),
  description: z.string(),
  inputDataTypeId: z.string().nullable(),
  outputDataTypeId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const functionListResponseSchema = z.array(functionResponseSchema);
export type FunctionResponse = z.infer<typeof functionResponseSchema>;
