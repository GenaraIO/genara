import { z } from "zod";
import { idPattern, namePattern } from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const ENV_VALUE_MAX_LENGTH = 8192;

// A file name: a letter or digit, then letters, digits, dots, dashes or underscores, 1-100 characters; no slash, so no path.
const FILE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

export const VariableSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    value: z.ZodDefault<z.ZodString>;
    kind: z.ZodDefault<
      z.ZodEnum<{ plaintext: "plaintext"; secret: "secret"; file: "file" }>
    >;
    fileName: z.ZodOptional<z.ZodString>;
  },
  z.core.$strip
> = z.object({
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
  value: z
    .string()
    .max(ENV_VALUE_MAX_LENGTH, "Value must be less than 8192 characters")
    .default(""),
  kind: z.enum(["plaintext", "secret", "file"]).default("plaintext"),
  // A file variable: the file the deployment mounts, one name, no path.
  fileName: z
    .string()
    .regex(FILE_NAME_PATTERN, "File name contains invalid characters")
    .optional(),
});

export type Variable = z.infer<typeof VariableSchema>;
export type VariableKind = Variable["kind"];

type VariableIssueSource = {
  variables: Record<
    string,
    { kind: VariableKind; value: string; fileName?: string | undefined }
  >;
  variableServiceAssociations: Record<
    string,
    { variableId: string; overrideValue?: string | undefined }
  >;
};

export function variableIssues(
  spec: VariableIssueSource,
): Array<[(string | number)[], string]> {
  const issues: Array<[(string | number)[], string]> = [];
  for (const [id, variable] of Object.entries(spec.variables)) {
    if (
      (variable.kind === "secret" || variable.kind === "file") &&
      variable.value !== ""
    ) {
      issues.push([
        ["variables", id, "value"],
        `A ${variable.kind} variable carries no value: it comes from the deployment config at runtime`,
      ]);
    }
    if (variable.kind === "file" && !variable.fileName) {
      issues.push([
        ["variables", id, "fileName"],
        "A file variable names the file it is mounted as",
      ]);
    }
    if (variable.kind !== "file" && variable.fileName !== undefined) {
      issues.push([
        ["variables", id, "fileName"],
        "Only a file variable has a file name",
      ]);
    }
  }
  for (const [id, association] of Object.entries(
    spec.variableServiceAssociations,
  )) {
    const variable = spec.variables[association.variableId];
    if (
      (variable?.kind === "secret" || variable?.kind === "file") &&
      association.overrideValue
    ) {
      issues.push([
        ["variableServiceAssociations", id, "overrideValue"],
        `A ${variable.kind} variable carries no override value`,
      ]);
    }
  }
  return issues;
}
