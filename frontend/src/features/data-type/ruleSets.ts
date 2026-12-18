import type { FieldConstraints } from "@genara-io/plugin-sdk/declaration";
import { mergeRuleSetConstraints, type RuleSet } from "@/features/rule-set";

export type RuleSetLookup = ReadonlyMap<string, RuleSet>;

type FieldWithRules = { ruleSetId?: string | null; constraints?: FieldConstraints | null };

export const EMPTY_RULE_SETS: RuleSetLookup = new Map();

export const buildRuleSetLookup = (sets: RuleSet[]): RuleSetLookup => new Map(sets.map((set) => [set.id, set]));

export const findFieldRuleSet = (field: FieldWithRules, lookup: RuleSetLookup): RuleSet | undefined =>
  field.ruleSetId ? lookup.get(field.ruleSetId) : undefined;

/** What the field checks: its set's rules with its own on top; an unknown set adds nothing. */
export function readEffectiveConstraints(field: FieldWithRules, lookup: RuleSetLookup): FieldConstraints | undefined {
  const merged = mergeRuleSetConstraints(findFieldRuleSet(field, lookup), field.constraints ?? undefined);
  return merged as FieldConstraints | undefined;
}

export const countEffectiveRules = (field: FieldWithRules, lookup: RuleSetLookup): number =>
  Object.keys(readEffectiveConstraints(field, lookup) ?? {}).length;

/** The fields as the generator sees them: a set's rules merged into each field that follows one. */
export function applyRuleSets<T extends FieldWithRules>(fields: T[], lookup: RuleSetLookup): T[] {
  if (lookup.size === 0) return fields;
  return fields.map((field) =>
    findFieldRuleSet(field, lookup) ? { ...field, constraints: readEffectiveConstraints(field, lookup) } : field,
  );
}

/** A set fits one field type: a new type that does not fit detaches it, and its rules stay on the field. */
export function buildTypeChangePatch<T extends { type?: string }>(
  field: FieldWithRules,
  patch: T,
  lookup: RuleSetLookup,
): T & FieldWithRules {
  const set = patch.type === undefined ? undefined : findFieldRuleSet(field, lookup);
  if (!set || set.fieldType.trim().toLowerCase() === patch.type!.trim().toLowerCase()) return patch;
  return { ...patch, ruleSetId: null, constraints: readEffectiveConstraints(field, lookup) ?? null };
}
