import {
  BROKEN_PATTERN_CODES,
  CONSTRAINTS,
  type ConstraintName,
  type FieldConstraints,
  type PatternIssueCode,
} from "@genara-io/plugin-sdk/declaration";
import { useT } from "@/i18n";
import type { ConstraintIssue } from "../DataTypeModal/dataTypePreview";
import { hasRuleValue, isConstraintFormat } from "./rules";

// The codes BROKEN_PATTERN_CODES leaves over; each has its own reason text.
type UnsupportedPatternCode = Exclude<
  PatternIssueCode,
  "empty" | "line-break" | "too-long" | "invalid"
>;

/** A rule's name ("Email format"), its one-line summary ("Max length 255") and why it is not generated. */
export function useRuleLabels() {
  const t = useT("dataTypeFields");

  const labelRule = (name: ConstraintName, constraints: FieldConstraints) =>
    name === "format" && isConstraintFormat(constraints.format)
      ? t(`formatRule.${constraints.format}`)
      : t(`rule.${name}`);

  const formatSummary = (name: ConstraintName, constraints: FieldConstraints) => {
    const value = constraints[name];
    return hasRuleValue(CONSTRAINTS[name].value) && value !== undefined
      ? `${labelRule(name, constraints)} ${String(value)}`
      : labelRule(name, constraints);
  };

  // A pattern outside the shared subset says which part every language cannot run alike.
  const formatIssue = (issue: ConstraintIssue, name: string) => {
    if (issue.update) return t("issue.update", { name, ...issue.update });
    return issue.pattern && !BROKEN_PATTERN_CODES.has(issue.pattern.code)
      ? t("pattern.unsupported", {
          name,
          reason: t(`pattern.reason.${issue.pattern.code as UnsupportedPatternCode}`),
        })
      : t(`issue.${issue.reason}`, { name });
  };

  return { labelRule, formatSummary, formatIssue };
}
