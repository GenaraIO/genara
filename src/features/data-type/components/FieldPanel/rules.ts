import {
  BROKEN_PATTERN_CODES,
  CONSTRAINT_FORMATS,
  CONSTRAINT_NAMES,
  CONSTRAINTS,
  findPatternIssue,
  type ConstraintFormat,
  type ConstraintName,
  type FieldConstraints,
  type PatternIssue,
  type SkippedConstraint,
} from "@genara-io/plugin-sdk/declaration";

export type RuleGroup = "length" | "format" | "pattern" | "text" | "number" | "array";
export type RuleKind = (typeof CONSTRAINTS)[ConstraintName]["value"];
export type RuleOption = {
  key: string;
  name: ConstraintName;
  format?: ConstraintFormat;
  group: RuleGroup;
};

export const RULE_GROUPS: readonly RuleGroup[] = [
  "length",
  "format",
  "pattern",
  "text",
  "number",
  "array",
];

export const isConstraintFormat = (value: unknown): value is ConstraintFormat =>
  (CONSTRAINT_FORMATS as readonly unknown[]).includes(value);

export function pickRuleGroup(name: ConstraintName): RuleGroup {
  const { target, value } = CONSTRAINTS[name];
  if (target !== "text") return target;
  if (value === "count") return "length";
  if (value === "format") return "format";
  if (value === "text") return "text";
  return "pattern";
}

/** One menu entry per rule; a format is one per value the field's type allows, since a field holds just one. */
export function buildRuleOptions(
  applicable: ConstraintName[],
  formats: readonly ConstraintFormat[] = CONSTRAINT_FORMATS,
): RuleOption[] {
  return applicable.flatMap((name): RuleOption[] =>
    name === "format"
      ? formats.map((format) => ({ key: `format:${format}`, name, format, group: "format" }))
      : [{ key: name, name, group: pickRuleGroup(name) }],
  );
}

export function isRuleAdded(
  option: RuleOption,
  constraints: FieldConstraints,
  pending: ConstraintName[],
): boolean {
  if (option.format) return constraints.format === option.format;
  return option.name in constraints || pending.includes(option.name);
}

/** Stored rules plus those added but not yet given a value, in the SDK's render order. */
export const listRuleNames = (
  constraints: FieldConstraints,
  pending: ConstraintName[],
): ConstraintName[] =>
  CONSTRAINT_NAMES.filter((name) => name in constraints || pending.includes(name));

// Null, not an empty object: it tells the save to clear what is stored.
export function setConstraint(
  current: FieldConstraints,
  name: ConstraintName,
  value: unknown,
): FieldConstraints | null {
  const next: Record<string, unknown> = { ...current };
  if (value === undefined) delete next[name];
  else next[name] = value;
  return Object.keys(next).length > 0 ? (next as FieldConstraints) : null;
}

// An empty box unsets the rule; a half-typed number keeps the last valid one.
export function parseRuleValue(
  kind: RuleKind,
  raw: string,
  previous: unknown,
): string | number | undefined {
  if (kind === "regex" || kind === "text") return raw || undefined;
  if (raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : (previous as number | undefined);
}

export const hasRuleValue = (kind: RuleKind) => kind !== "flag" && kind !== "format";

export function pickRuleUnit(name: ConstraintName): "characters" | "items" | null {
  const { target, value } = CONSTRAINTS[name];
  if (value !== "count") return null;
  return target === "array" ? "items" : "characters";
}

/** The issue of a pattern typed in this edit; one saved like that before stays a warning, so old data still saves. */
export const findNewPatternIssue = (
  pattern: string | undefined,
  saved: string | undefined,
): PatternIssue | undefined =>
  pattern === undefined || pattern === saved ? undefined : findPatternIssue(pattern);

/** The pattern as a rule that is not generated, where no declaration style previews it (the rule sets page). */
export function listPatternIssues(
  constraints: FieldConstraints | null | undefined,
): SkippedConstraint[] {
  const pattern =
    constraints?.pattern === undefined ? undefined : findPatternIssue(constraints.pattern);
  if (!pattern) return [];
  return [
    {
      name: "pattern",
      reason: BROKEN_PATTERN_CODES.has(pattern.code) ? "invalid" : "unsupported",
      pattern,
    },
  ];
}
