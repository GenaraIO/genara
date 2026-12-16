import { z } from "zod";
import type { FieldConstraints } from "@genara-io/sdk-spec";
import { descriptionSchema, nameSchema } from "./common";
import { fieldConstraintsSchema } from "./data-type";

export const RULE_SET_SUGGEST_LIMIT = 20;
export const RULE_SET_FIELD_LIMIT = 200;

// Stored lower-case by project-service; the editor lower-cases before sending.
const suggestNameSchema = z
  .string()
  .trim()
  .min(1, "ERR_FIELD_NAME_REQUIRED")
  .max(100, "ERR_FIELD_NAME_TOO_LONG");

export const createRuleSetSchema = z
  .object({
    name: nameSchema(100, "ERR_RULE_SET_NAME_REQUIRED", "ERR_RULE_SET_NAME_TOO_LONG"),
    fieldType: z
      .string()
      .trim()
      .min(1, "ERR_FIELD_TYPE_REQUIRED")
      .max(100, "ERR_FIELD_TYPE_TOO_LONG"),
    description: descriptionSchema(),
    constraints: fieldConstraintsSchema,
    suggestFor: z
      .array(suggestNameSchema)
      .max(RULE_SET_SUGGEST_LIMIT, "ERR_CLIENT_FIELD_INVALID")
      .optional(),
  })
  .strict();

// Null clears the description; every other key absent leaves the stored value alone.
export const updateRuleSetSchema = createRuleSetSchema
  .extend({ description: descriptionSchema().nullable() })
  .partial();

export const attachRuleSetFieldsSchema = z
  .object({
    fieldIds: z
      .array(z.string().min(1, "ERR_RULE_SET_FIELDS_INVALID"))
      .min(1, "ERR_RULE_SET_FIELDS_INVALID")
      .max(RULE_SET_FIELD_LIMIT, "ERR_RULE_SET_FIELDS_INVALID"),
  })
  .strict();

export type CreateRuleSetRequest = z.infer<typeof createRuleSetSchema>;
export type UpdateRuleSetRequest = z.infer<typeof updateRuleSetSchema>;

export type RuleSetUsage = {
  fieldId: string;
  fieldName: string;
  dataTypeId: string;
  dataTypeName: string;
};

export type RuleSetResponse = {
  id: string;
  projectId: string;
  name: string;
  fieldType: string;
  description: string | null;
  constraints: FieldConstraints;
  suggestFor: string[];
  usedBy: RuleSetUsage[];
  createdAt: string;
  updatedAt: string;
};

// Loose for the reason given in project.ts.
const ruleSetUsageSchema = z.looseObject({
  fieldId: z.string(),
  fieldName: z.string(),
  dataTypeId: z.string(),
  dataTypeName: z.string(),
});

export const ruleSetResponseSchema: z.ZodType<RuleSetResponse> = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  fieldType: z.string(),
  description: z.string().nullable(),
  constraints: fieldConstraintsSchema,
  suggestFor: z.array(z.string()),
  usedBy: z.array(ruleSetUsageSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const ruleSetListResponseSchema = z.array(ruleSetResponseSchema);
