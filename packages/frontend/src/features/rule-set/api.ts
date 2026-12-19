import { projectAxios } from "@/api/client";
import { parseResponse } from "@/api/parseResponse";
import { API_ENDPOINTS } from "@core/utils/constants";
import { canDeleteResultSchema, type CanDeleteResult } from "@core/schemas/reference-check";
import {
  attachRuleSetFieldsSchema,
  createRuleSetSchema,
  ruleSetListResponseSchema,
  ruleSetResponseSchema,
  updateRuleSetSchema,
  type CreateRuleSetRequest,
  type RuleSetResponse,
  type UpdateRuleSetRequest,
} from "@core/schemas/rule-set";
import type { RuleSetFieldCandidate } from "./types";

export const getRuleSets = async (projectId: string): Promise<RuleSetResponse[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.RULE_SETS.LIST(projectId));
  return parseResponse(ruleSetListResponseSchema, data ?? [], "GET /rule-sets");
};

export const createRuleSet = async (
  projectId: string,
  input: CreateRuleSetRequest,
): Promise<RuleSetResponse> => {
  const payload = createRuleSetSchema.parse(input);
  const { data } = await projectAxios.post(API_ENDPOINTS.RULE_SETS.LIST(projectId), payload);
  return parseResponse(ruleSetResponseSchema, data, "POST /rule-sets");
};

export const updateRuleSet = async (
  projectId: string,
  id: string,
  input: UpdateRuleSetRequest,
): Promise<RuleSetResponse> => {
  const payload = updateRuleSetSchema.parse(input);
  const { data } = await projectAxios.patch(API_ENDPOINTS.RULE_SETS.ONE(projectId, id), payload);
  return parseResponse(ruleSetResponseSchema, data, "PATCH /rule-sets/:id");
};

export const deleteRuleSet = async (projectId: string, id: string): Promise<void> => {
  await projectAxios.delete(API_ENDPOINTS.RULE_SETS.ONE(projectId, id));
};

export const attachRuleSetFields = async (
  projectId: string,
  id: string,
  fieldIds: string[],
): Promise<RuleSetResponse> => {
  const payload = attachRuleSetFieldsSchema.parse({ fieldIds });
  const { data } = await projectAxios.post(API_ENDPOINTS.RULE_SETS.FIELDS(projectId, id), payload);
  return parseResponse(ruleSetResponseSchema, data, "POST /rule-sets/:id/fields");
};

export const detachRuleSetField = async (
  projectId: string,
  id: string,
  fieldId: string,
): Promise<RuleSetResponse> => {
  const { data } = await projectAxios.delete(API_ENDPOINTS.RULE_SETS.FIELD(projectId, id, fieldId));
  return parseResponse(ruleSetResponseSchema, data, "DELETE /rule-sets/:id/fields/:fieldId");
};

type RawField = {
  id?: unknown;
  name?: unknown;
  isPredefinedDataType?: unknown;
  dataTypeId?: unknown;
  ruleSetId?: unknown;
};
type RawDataType = { id?: unknown; name?: unknown; fields?: unknown };

const readString = (value: unknown): string => (typeof value === "string" ? value : "");

// Same type naming as the data type list: a predefined id lower-cased, a reference by its name.
function readFieldType(field: RawField, names: Map<string, string>): string {
  const target = readString(field.dataTypeId);
  return field.isPredefinedDataType === false ? (names.get(target) ?? "") : target.toLowerCase();
}

export function buildFieldCandidates(raw: unknown): RuleSetFieldCandidate[] {
  if (!Array.isArray(raw)) return [];
  const dataTypes = raw as RawDataType[];
  const names = new Map(dataTypes.map((dt) => [readString(dt.id), readString(dt.name)]));
  return dataTypes.flatMap((dt) =>
    (Array.isArray(dt.fields) ? (dt.fields as RawField[]) : [])
      .filter((field) => readString(field.id) !== "")
      .map((field) => ({
        fieldId: readString(field.id),
        fieldName: readString(field.name),
        dataTypeId: readString(dt.id),
        dataTypeName: readString(dt.name),
        type: readFieldType(field, names),
        ruleSetId: readString(field.ruleSetId) || null,
      })),
  );
}

// The mapped data type list carries no field ids, and attaching needs them.
export const getRuleSetFieldCandidates = async (
  projectId: string,
): Promise<RuleSetFieldCandidate[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.DATA_TYPES.LIST(projectId));
  return buildFieldCandidates(data);
};

export const getRuleSetCanDelete = async (projectId: string, id: string): Promise<CanDeleteResult> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.RULE_SETS.CAN_DELETE(projectId, id));
  return parseResponse(canDeleteResultSchema, data, "GET /rule-sets/:id/can-delete");
};
