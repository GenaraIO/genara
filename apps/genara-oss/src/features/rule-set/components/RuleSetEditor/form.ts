import type { FieldConstraints } from "@genara-io/sdk-spec";
import { normalizeSuggestNames } from "../../model";
import type { RuleSet, RuleSetInput, RuleSetPatch } from "../../types";

export type RuleSetForm = {
  name: string;
  fieldType: string;
  description: string;
  constraints: FieldConstraints | null;
  suggestOn: boolean;
  suggestNames: string[];
};

export function buildForm(set: RuleSet | undefined, defaultType: string): RuleSetForm {
  return {
    name: set?.name ?? "",
    fieldType: set?.fieldType ?? defaultType,
    description: set?.description ?? "",
    constraints: set && Object.keys(set.constraints).length > 0 ? set.constraints : null,
    suggestOn: (set?.suggestFor.length ?? 0) > 0,
    suggestNames: set?.suggestFor ?? [],
  };
}

// The switch off sends an empty list: that is how project-service stores "do not suggest".
export function buildPayload(form: RuleSetForm): RuleSetInput {
  const description = form.description.trim();
  return {
    name: form.name.trim(),
    fieldType: form.fieldType,
    ...(description ? { description } : {}),
    constraints: form.constraints ?? {},
    suggestFor: form.suggestOn ? normalizeSuggestNames(form.suggestNames) : [],
  };
}

const isSameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const sortKeys = (constraints: FieldConstraints) =>
  Object.fromEntries(Object.entries(constraints).sort(([a], [b]) => a.localeCompare(b)));

/** Only what differs from the stored set; an emptied description is sent as null to clear it. */
export function buildPatch(set: RuleSet, payload: RuleSetInput): RuleSetPatch {
  const patch: RuleSetPatch = {};
  if (payload.name !== set.name) patch.name = payload.name;
  if (payload.fieldType !== set.fieldType) patch.fieldType = payload.fieldType;
  if ((payload.description ?? null) !== (set.description || null))
    patch.description = payload.description ?? null;
  if (!isSameJson(sortKeys(payload.constraints), sortKeys(set.constraints)))
    patch.constraints = payload.constraints;
  if (!isSameJson(payload.suggestFor ?? [], set.suggestFor))
    patch.suggestFor = payload.suggestFor ?? [];
  return patch;
}

// Compared as payloads: the switch on without any name saves the same as off.
export function isFormChanged(form: RuleSetForm, baseline: RuleSetForm): boolean {
  const comparable = (value: RuleSetForm) => {
    const payload = buildPayload(value);
    return { ...payload, constraints: sortKeys(payload.constraints) };
  };
  return !isSameJson(comparable(form), comparable(baseline));
}
