import type { FieldConstraints } from "@genara-io/sdk-spec";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { RuleSet } from "./types";

export const DATA_TYPES_TAB_PARAM = "tab";
export const RULE_SETS_TAB = "rule-sets";
export const RULE_SET_PARAM = "set";
export const NEW_RULE_SET = "new";

/** The data types page on its rule sets tab, with that set selected. */
export function buildRuleSetHref(ref: ProjectRef, ruleSetId?: string): string {
  const query = new URLSearchParams({ [DATA_TYPES_TAB_PARAM]: RULE_SETS_TAB });
  if (ruleSetId) query.set(RULE_SET_PARAM, ruleSetId);
  return `${ROUTES.projectDataTypes(ref)}?${query.toString()}`;
}

// project-service compares the stored type strings without case.
export const isSameFieldType = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

const escapeForRegExp = (text: string) =>
  // Prefixes every regex metacharacter with a backslash so the text matches literally.
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `username` matches only itself; a `*` stands for any run of characters, e.g. `*name`. */
export function matchesSuggestedName(pattern: string, fieldName: string): boolean {
  const name = fieldName.trim().toLowerCase();
  const wanted = pattern.trim().toLowerCase();
  if (!wanted.includes("*")) return wanted === name;
  const body = wanted.split("*").map(escapeForRegExp).join(".*");
  // The whole name has to match the pattern, any characters where the pattern has a star.
  return new RegExp(`^${body}$`).test(name);
}

const isSuggestedFor = (set: RuleSet, fieldName: string) =>
  set.suggestFor.some((pattern) => matchesSuggestedName(pattern, fieldName));

/** Sets a field of this type can use: those suggested for its name first, then by name. */
export function pickSuggestedRuleSets(
  sets: RuleSet[],
  field: { name: string; type: string },
): RuleSet[] {
  const rank = (set: RuleSet) => (isSuggestedFor(set, field.name) ? 0 : 1);
  return sets
    .filter((set) => isSameFieldType(set.fieldType, field.type))
    .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

/** The rules a field follows: the set's, with the field's own keyword winning on a clash. */
export function mergeRuleSetConstraints(
  set: RuleSet | undefined,
  own: FieldConstraints | undefined,
): FieldConstraints | undefined {
  const merged = { ...set?.constraints, ...own };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

export const countRules = (constraints: FieldConstraints | null | undefined): number =>
  Object.keys(constraints ?? {}).length;

/** Lower-cased and trimmed, as project-service stores it; empty or repeated names are dropped. */
export function normalizeSuggestNames(names: string[]): string[] {
  const cleaned = names.map((name) => name.trim().toLowerCase()).filter((name) => name !== "");
  return [...new Set(cleaned)];
}
