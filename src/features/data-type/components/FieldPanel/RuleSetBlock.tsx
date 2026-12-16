"use client";

import { AlertTriangle, ArrowUpRight, ListChecks } from "lucide-react";
import type { ConstraintName } from "@genara-io/plugin-sdk/declaration";
import { Tooltip } from "@/components/ui";
import type { RuleSet } from "@/features/rule-set";
import { useT } from "@/i18n";
import type { ConstraintIssue } from "../DataTypeModal/dataTypePreview";
import { listRuleNames } from "./rules";
import { useRuleLabels } from "./useRuleLabels";
import styles from "./FieldPanel.module.scss";

type RuleSetBlockProps = {
  // Undefined when the field names a set the project no longer has.
  set: RuleSet | undefined;
  issues: Map<ConstraintName, ConstraintIssue>;
  editHref?: string;
  readOnly: boolean;
  onRemove: () => void;
};

/** The set a field follows: its rules read-only, a way to edit the set elsewhere, and a way out. */
export function RuleSetBlock({ set, issues, editHref, readOnly, onRemove }: RuleSetBlockProps) {
  const t = useT("dataTypeFields");
  const { labelRule, formatSummary, formatIssue } = useRuleLabels();
  const name = set?.name ?? t("ruleSet.missingName");
  const constraints = set?.constraints ?? {};

  return (
    <div className={styles.ruleSet}>
      <div className={styles.ruleSetHead}>
        <ListChecks size={13} className={styles.ruleSetIcon} aria-hidden />
        <span className={styles.ruleSetLabel}>{t("ruleSet.label")}</span>
        <span className={styles.ruleSetName} title={name}>
          {name}
        </span>
        <span className={styles.spacer} />
        {!readOnly && set && editHref && (
          <a
            href={editHref}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.ruleSetLink}
            aria-label={t("ruleSet.editLabel", { name })}>
            {t("ruleSet.edit")}
            <ArrowUpRight size={12} aria-hidden />
          </a>
        )}
        {!readOnly && (
          <button
            type="button"
            className={styles.ruleSetRemove}
            aria-label={t("ruleSet.removeLabel", { name })}
            onClick={onRemove}>
            {t("ruleSet.remove")}
          </button>
        )}
      </div>
      {set ? (
        <>
          <ul className={styles.ruleSetChips} aria-label={t("ruleSet.rulesLabel", { name })}>
            {listRuleNames(constraints, []).map((rule) => {
              const issue = issues.get(rule);
              const message = issue ? formatIssue(issue, labelRule(rule, constraints)) : undefined;
              return (
                <li
                  key={rule}
                  className={`${styles.ruleSetChip} ${issue ? styles.ruleSetChipIssue : ""}`}>
                  {message && (
                    <Tooltip>
                      <Tooltip.Trigger>
                        <button
                          type="button"
                          className={styles.warningButton}
                          aria-label={t("rules.notGenerated")}>
                          <AlertTriangle size={11} className={styles.warning} aria-hidden />
                        </button>
                      </Tooltip.Trigger>
                      <Tooltip.Content>{message}</Tooltip.Content>
                    </Tooltip>
                  )}
                  {formatSummary(rule, constraints)}
                </li>
              );
            })}
          </ul>
          <p className={styles.ruleSetNote}>{t("ruleSet.follows")}</p>
        </>
      ) : (
        <p className={styles.ruleSetNote}>{t("ruleSet.missing")}</p>
      )}
    </div>
  );
}

type RuleSetSuggestionsProps = {
  sets: RuleSet[];
  manageHref?: string;
  onPick: (ruleSetId: string) => void;
};

/** "Use a rule set:" with the few sets that fit this field; hidden when none does. */
export function RuleSetSuggestions({ sets, manageHref, onPick }: RuleSetSuggestionsProps) {
  const t = useT("dataTypeFields");
  if (sets.length === 0) return null;
  return (
    <div className={styles.ruleSetUse}>
      <span className={styles.ruleSetUseLabel}>{t("ruleSet.use")}</span>
      {sets.map((set) => (
        <button
          key={set.id}
          type="button"
          className={styles.ruleSetOption}
          title={set.name}
          aria-label={t("ruleSet.useLabel", { name: set.name })}
          onClick={() => onPick(set.id)}>
          <ListChecks size={12} aria-hidden />
          <span className={styles.ruleSetOptionName}>{set.name}</span>
        </button>
      ))}
      {manageHref && (
        <a
          href={manageHref}
          target="_blank"
          rel="noopener noreferrer"
          className={styles.ruleSetLink}
          aria-label={t("ruleSet.manageLabel")}>
          {t("ruleSet.manage")}
        </a>
      )}
    </div>
  );
}
