import type { FieldConstraints } from "@genara-io/model";
import type { RuleSetResponse } from "@core/schemas/rule-set";

export type RuleSet = RuleSetResponse;

export type RuleSetInput = {
  name: string;
  fieldType: string;
  description?: string;
  constraints: FieldConstraints;
  suggestFor?: string[];
};

export type RuleSetPatch = Partial<{
  name: string;
  fieldType: string;
  description: string | null;
  constraints: FieldConstraints;
  suggestFor: string[];
}>;

/** One field of the project's data types, as the "Apply to fields" picker offers it. */
export type RuleSetFieldCandidate = {
  fieldId: string;
  fieldName: string;
  dataTypeId: string;
  dataTypeName: string;
  type: string;
  ruleSetId: string | null;
};
