import { z } from "zod";
import { idPattern } from "./helpers/regex-validation-patterns";
import { displayNameType, timestampType, type TimestampType } from "./helpers/common-zod-types";

// Required, not `descriptionType` (that one is optional): the platform's column is required (empty string allowed,
// undefined is not), as it was for the process before.
const requiredDescriptionType: z.ZodString = z
  .string()
  .trim()
  .max(500, "Description must be less than 500 characters");

const refId = (label: string): z.ZodString =>
  z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, `Invalid ${label} ID format`);

/**
 * A unit of work of one service, with an optional input and output type, like a primitive function (13.0.0, was a process).
 * Called in process within a workload, over RPC across workloads; the types are the messages of an RPC.
 */
export const FunctionSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodString;
    serviceId: z.ZodString;
    inputDataTypeId: z.ZodOptional<z.ZodString>;
    outputDataTypeId: z.ZodOptional<z.ZodString>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  // Letters of any script, as the platform takes them: "Datentyp ändern".
  name: displayNameType,
  description: requiredDescriptionType,
  // The service it belongs to; the specification checks that it exists, see functionIssues.
  serviceId: refId("service"),
  // What it takes, a data type of the spec; absent means nothing.
  inputDataTypeId: refId("data type").optional(),
  // What it returns; absent means nothing.
  outputDataTypeId: refId("data type").optional(),
});

export type SpecFunction = z.infer<typeof FunctionSchema>;

/** Every message functionIssues can report, by key. */
export const FUNCTION_ISSUES = {
  serviceMissing: "Function names a service that does not exist",
  inputMissing: "Function names an input data type that does not exist",
  outputMissing: "Function names an output data type that does not exist",
} as const;

type FunctionView = {
  functions: Record<
    string,
    { serviceId?: string; inputDataTypeId?: string; outputDataTypeId?: string }
  >;
  services: Record<string, unknown>;
  dataTypes?: Record<string, unknown>;
};

/** Ownership and type problems of the functions, as [path, message] pairs. */
export function functionIssues(spec: FunctionView): [string[], string][] {
  const issues: [string[], string][] = [];
  const types = spec.dataTypes ?? {};
  for (const [id, fn] of Object.entries(spec.functions)) {
    if (!fn.serviceId || !(fn.serviceId in spec.services))
      issues.push([[id, "serviceId"], FUNCTION_ISSUES.serviceMissing]);
    if (fn.inputDataTypeId && !(fn.inputDataTypeId in types))
      issues.push([[id, "inputDataTypeId"], FUNCTION_ISSUES.inputMissing]);
    if (fn.outputDataTypeId && !(fn.outputDataTypeId in types))
      issues.push([[id, "outputDataTypeId"], FUNCTION_ISSUES.outputMissing]);
  }
  return issues;
}
