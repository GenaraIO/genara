"use client";

import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronRight, Search, X } from "lucide-react";
import {
  CONSTRAINTS,
  PATTERN_MAX_LENGTH,
  TEXT_CHECK_MAX_LENGTH,
  type ConstraintFormat,
  type ConstraintName,
  type FieldConstraints,
} from "@genara-io/plugin-sdk/declaration";
import { Textbox, Tooltip } from "@/components/ui";
import { mergeRuleSetConstraints, pickSuggestedRuleSets, type RuleSet } from "@/features/rule-set";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import type { ConstraintIssue } from "../DataTypeModal/dataTypePreview";
import AddRuleMenu, { type AddRuleMenuRuleSets } from "./AddRuleMenu";
import { RuleSetBlock, RuleSetSuggestions } from "./RuleSetBlock";
import SaveAsSetDialog from "./SaveAsSetDialog";
import {
  buildRuleOptions,
  hasRuleValue,
  listRuleNames,
  parseRuleValue,
  pickRuleUnit,
  setConstraint,
  type RuleOption,
} from "./rules";
import { useRuleLabels } from "./useRuleLabels";
import styles from "./FieldPanel.module.scss";

const SUGGESTION_LIMIT = 3;

export type NewRuleSet = { name: string; fieldType: string; constraints: FieldConstraints };

/** The project's rule sets as the panel needs them; the modal fills it. */
export type FieldPanelRuleSets = {
  // Undefined while the list loads; the panel then shows no set at all.
  sets: RuleSet[] | undefined;
  // Undefined outside a project route; the panel then offers no links.
  buildHref?: (ruleSetId?: string) => string;
  onCreate?: (input: NewRuleSet) => Promise<RuleSet>;
};

export type RuleSetPatch = { ruleSetId: string | null; constraints?: FieldConstraints | null };

// The rule sets page reuses this section for a set's own rules, without any of the set parts.
type ValidationSectionProps = {
  fieldId: string;
  fieldName?: string;
  fieldType?: string;
  constraints: FieldConstraints | null | undefined;
  ruleSetId?: string | null;
  ruleSets?: FieldPanelRuleSets;
  typeLabel: string;
  applicable: ConstraintName[];
  /** The formats the field's type allows; a DATE takes only `date`. Absent: every format. */
  formats?: readonly ConstraintFormat[];
  issues: ConstraintIssue[];
  error?: string;
  ruleSetError?: string;
  readOnly: boolean;
  onChange: (constraints: FieldConstraints | null) => void;
  onRuleSetChange?: (patch: RuleSetPatch) => void;
};

export default function ValidationSection({
  fieldId,
  fieldName = "",
  fieldType = "",
  constraints,
  ruleSetId,
  ruleSets,
  typeLabel,
  applicable,
  formats,
  issues,
  error,
  ruleSetError,
  readOnly,
  onChange,
  onRuleSetChange,
}: ValidationSectionProps) {
  const t = useT("dataTypeFields");
  const { labelRule: labelFor, formatSummary: summarize, formatIssue } = useRuleLabels();
  const [open, setOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<ConstraintName[]>([]);
  const [focusName, setFocusName] = useState<ConstraintName | null>(null);
  const [isSaveOpen, setSaveOpen] = useState(false);
  const current = constraints ?? {};
  const names = listRuleNames(current, pending);
  const issueByName = new Map(issues.map((issue) => [issue.name, issue]));

  const sets = onRuleSetChange ? ruleSets?.sets : undefined;
  const showsSet = !!ruleSetId && !!sets;
  const attached = showsSet ? sets.find((set) => set.id === ruleSetId) : undefined;
  const effective = mergeRuleSetConstraints(attached, current) ?? {};
  const ruleTotal = new Set([...listRuleNames(effective, []), ...names]).size;
  const fitting = sets ? pickSuggestedRuleSets(sets, { name: fieldName, type: fieldType }) : [];
  const manageHref = ruleSets?.buildHref?.();
  const canSaveAsSet =
    !readOnly && !!sets && !!ruleSets?.onCreate && Object.keys(effective).length > 0;

  const labelRule = (name: ConstraintName) => labelFor(name, current);

  const keepPending = (name: ConstraintName) =>
    setPending((list) => (list.includes(name) ? list : [...list, name]));

  const set = (name: ConstraintName, value: unknown) =>
    onChange(setConstraint(current, name, value));

  const remove = (name: ConstraintName) => {
    setPending((list) => list.filter((each) => each !== name));
    if (name in current) set(name, undefined);
  };

  const pick = (option: RuleOption) => {
    setOpen(true);
    setQuery("");
    if (option.format) return set("format", option.format);
    if (CONSTRAINTS[option.name].value === "flag") return set(option.name, true);
    keepPending(option.name);
    setFocusName(option.name);
  };

  const attach = (id: string) => {
    setOpen(true);
    onRuleSetChange?.({ ruleSetId: id });
  };

  // Every rule the field checks moves into the set, so nothing it checked before gets lost.
  const saveAsSet = async (name: string) => {
    const created = await ruleSets!.onCreate!({ name, fieldType, constraints: effective });
    setPending([]);
    setSaveOpen(false);
    onRuleSetChange?.({ ruleSetId: created.id, constraints: null });
    toast.success(translate("dataTypeFields", "ruleSet.saved", { name: created.name }), {
      detail: translate("dataTypeFields", "ruleSet.savedDetail"),
    });
  };

  const changeValue = (name: ConstraintName, raw: string) => {
    const next = parseRuleValue(CONSTRAINTS[name].value, raw, current[name]);
    if (next === undefined) keepPending(name);
    set(name, next);
  };

  const summaryParts = [
    ...(attached ? [t("ruleSet.summary", { name: attached.name })] : []),
    ...names.map((name) => summarize(name, current)),
  ];
  const menuRuleSets: AddRuleMenuRuleSets | undefined = sets
    ? { sets: fitting, currentId: ruleSetId, manageHref, onPick: attach }
    : undefined;

  const needle = query.trim().toLowerCase();
  const visible = names.filter((name) => labelRule(name).toLowerCase().includes(needle));

  return (
    <div className={styles.validation}>
      <div className={styles.validationHead}>
        <button
          type="button"
          className={styles.validationToggle}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}>
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <span className={styles.validationTitle}>{t("rules.title")}</span>
          <span className={styles.countBadge}>{ruleTotal}</span>
          {issues.length > 0 && (
            <Tooltip>
              <Tooltip.Trigger>
                <AlertTriangle
                  size={13}
                  className={styles.warning}
                  aria-label={t("rules.notGenerated")}
                />
              </Tooltip.Trigger>
              <Tooltip.Content>
                {issues.map((issue) => formatIssue(issue, labelRule(issue.name))).join(" ")}
              </Tooltip.Content>
            </Tooltip>
          )}
        </button>
        <span className={styles.spacer} />
        {canSaveAsSet && (
          <button
            type="button"
            className={styles.saveAsSetButton}
            title={t("ruleSet.saveAsHint")}
            onClick={() => setSaveOpen(true)}>
            {t("ruleSet.saveAs")}
          </button>
        )}
        {!readOnly && (
          <AddRuleMenu
            options={buildRuleOptions(applicable, formats)}
            constraints={current}
            pending={pending}
            typeLabel={typeLabel}
            onPick={pick}
            ruleSets={menuRuleSets}
          />
        )}
      </div>

      {!open && (
        <p className={styles.summary}>
          {summaryParts.length > 0 ? summaryParts.join(" · ") : t("rules.summaryNone")}
        </p>
      )}

      {open && showsSet && (
        <RuleSetBlock
          set={attached}
          issues={issueByName}
          editHref={attached ? ruleSets?.buildHref?.(attached.id) : undefined}
          readOnly={readOnly}
          onRemove={() => onRuleSetChange?.({ ruleSetId: null })}
        />
      )}

      {ruleSetError && <Textbox.Error className={styles.error}>{ruleSetError}</Textbox.Error>}

      {open && sets && !ruleSetId && !readOnly && (
        <RuleSetSuggestions
          sets={fitting.slice(0, SUGGESTION_LIMIT)}
          manageHref={manageHref}
          onPick={attach}
        />
      )}

      {open && showsSet && names.length > 0 && (
        <p className={styles.ownRulesLabel}>{t("ruleSet.own")}</p>
      )}

      {open && names.length > 0 && (
        <label className={styles.filter}>
          <Search size={12} aria-hidden />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("rules.filter")}
            aria-label={t("rules.filter")}
          />
        </label>
      )}

      {open && names.length === 0 && !showsSet && (
        <p className={styles.muted}>
          {applicable.length === 0 ? t("rules.none") : t("rules.empty")}
        </p>
      )}

      {open && names.length > 0 && visible.length === 0 && (
        <p className={styles.muted}>{t("rules.noMatches", { query: query.trim() })}</p>
      )}

      {open &&
        visible.map((name) => {
          const kind = CONSTRAINTS[name].value;
          const label = labelRule(name);
          const unit = pickRuleUnit(name);
          const issue = issueByName.get(name);
          const value = current[name];
          return (
            <div key={name} className={`${styles.rule} ${issue ? styles.ruleWithIssue : ""}`}>
              <span className={styles.ruleLabel}>{label}</span>
              <span className={styles.ruleValue}>
                {hasRuleValue(kind) && (
                  <input
                    className={styles.ruleInput}
                    aria-label={t("rules.value", { name: label })}
                    type={kind === "regex" || kind === "text" ? "text" : "number"}
                    maxLength={
                      kind === "text"
                        ? TEXT_CHECK_MAX_LENGTH
                        : kind === "regex"
                          ? PATTERN_MAX_LENGTH
                          : undefined
                    }
                    step={kind === "count" ? 1 : "any"}
                    min={kind === "count" ? 0 : undefined}
                    value={value === undefined ? "" : String(value)}
                    placeholder={kind === "regex" ? "^[a-z]+$" : undefined}
                    autoFocus={focusName === name}
                    disabled={readOnly}
                    onChange={(event) => changeValue(name, event.target.value)}
                  />
                )}
                {unit && <span className={styles.ruleUnit}>{t(`unit.${unit}`)}</span>}
              </span>
              {issue ? (
                <Tooltip>
                  <Tooltip.Trigger>
                    <button
                      type="button"
                      className={styles.warningButton}
                      aria-label={t("rules.notGenerated")}>
                      <AlertTriangle size={13} className={styles.warning} aria-hidden />
                    </button>
                  </Tooltip.Trigger>
                  <Tooltip.Content>{formatIssue(issue, label)}</Tooltip.Content>
                </Tooltip>
              ) : (
                <span />
              )}
              {readOnly ? (
                <span />
              ) : (
                <button
                  type="button"
                  className={styles.ruleRemove}
                  aria-label={t("rules.remove", { name: label })}
                  onClick={() => remove(name)}>
                  <X size={14} aria-hidden />
                </button>
              )}
              {issue && <p className={styles.ruleIssue}>{formatIssue(issue, label)}</p>}
            </div>
          );
        })}

      {error && <Textbox.Error className={styles.error}>{error}</Textbox.Error>}

      {isSaveOpen && (
        <SaveAsSetDialog
          defaultName={fieldName.trim()}
          typeLabel={typeLabel}
          ruleCount={Object.keys(effective).length}
          onSave={saveAsSet}
          onClose={() => setSaveOpen(false)}
        />
      )}
    </div>
  );
}
