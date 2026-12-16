"use client";

import { useMemo, useState } from "react";
import { Select, type SelectOption } from "@/components/ui";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useRuleSetFieldCandidates, useRuleSetMutations } from "../../hooks";
import { isSameFieldType } from "../../model";
import type { RuleSet, RuleSetFieldCandidate } from "../../types";
import styles from "./RuleSetEditor.module.scss";

type RuleSetUsageProps = {
  projectId: string;
  projectRef: ProjectRef;
  ruleSet: RuleSet | undefined;
  typeLabel: string;
  setNames: Map<string, string>;
};

export function buildCandidateOptions(
  candidates: RuleSetFieldCandidate[],
  ruleSet: RuleSet,
  setNames: Map<string, string>,
  describeOther: (name: string) => string,
): SelectOption[] {
  return candidates
    .filter(
      (field) => field.ruleSetId !== ruleSet.id && isSameFieldType(field.type, ruleSet.fieldType),
    )
    .map((field) => {
      const other = field.ruleSetId ? setNames.get(field.ruleSetId) : undefined;
      return {
        value: field.fieldId,
        label: `${field.dataTypeName}.${field.fieldName}`,
        group: field.dataTypeName,
        ...(other ? { hint: describeOther(other) } : {}),
      };
    });
}

function ApplyToFields({
  projectId,
  ruleSet,
  typeLabel,
  setNames,
  onDone,
}: {
  projectId: string;
  ruleSet: RuleSet;
  typeLabel: string;
  setNames: Map<string, string>;
  onDone: () => void;
}) {
  const t = useT("ruleSets");
  const [picked, setPicked] = useState<string[]>([]);
  const { data: candidates = [], isLoading } = useRuleSetFieldCandidates(projectId);
  const { attach } = useRuleSetMutations(projectId);
  const options = useMemo(
    () =>
      buildCandidateOptions(candidates, ruleSet, setNames, (name) =>
        t("apply.usesOther", { name }),
      ),
    [candidates, ruleSet, setNames, t],
  );

  const apply = () =>
    attach.mutate(
      { id: ruleSet.id, fieldIds: picked },
      {
        onSuccess: () => {
          toast.success(t("toast.applied", { name: ruleSet.name, count: picked.length }));
          onDone();
        },
        onError: (e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_RULE_SET_SAVE_FAILED")),
      },
    );

  if (!isLoading && options.length === 0) {
    return (
      <div className={styles.applyRow}>
        <p className={styles.note}>{t("apply.none", { type: typeLabel })}</p>
        <button type="button" className={styles.linkButton} onClick={onDone}>
          {t("apply.cancel")}
        </button>
      </div>
    );
  }

  return (
    <div className={styles.apply}>
      <Select label={t("apply.label")}>
        <Select.Input
          values={picked}
          onValuesChange={setPicked}
          options={options}
          loading={isLoading}
          placeholder={t("apply.placeholder")}>
          <Select.Search placeholder={t("apply.search")}>
            <Select.Counter />
          </Select.Search>
          <Select.Options />
        </Select.Input>
      </Select>
      <div className={styles.applyRow}>
        <button type="button" className="secondary-button small-button" onClick={onDone}>
          {t("apply.cancel")}
        </button>
        <button
          type="button"
          className="cta-button small-button"
          disabled={picked.length === 0 || attach.isPending}
          onClick={apply}>
          {t("apply.confirm")}
        </button>
      </div>
    </div>
  );
}

export default function RuleSetUsage({
  projectId,
  projectRef,
  ruleSet,
  typeLabel,
  setNames,
}: RuleSetUsageProps) {
  const t = useT("ruleSets");
  const [applying, setApplying] = useState(false);
  const { detach } = useRuleSetMutations(projectId);
  const usedBy = ruleSet?.usedBy ?? [];

  const remove = (fieldId: string, label: string) => {
    if (!ruleSet) return;
    detach.mutate(
      { id: ruleSet.id, fieldId },
      {
        onSuccess: () => toast.success(t("toast.detached", { field: label, name: ruleSet.name })),
        onError: (e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_RULE_SET_SAVE_FAILED")),
      },
    );
  };

  return (
    <section className={styles.block}>
      <div className={styles.blockHead}>
        <span className={styles.sectionTitle}>{t("usedBy.title", { count: usedBy.length })}</span>
        {!applying && (
          <button
            type="button"
            className={styles.ghostButton}
            disabled={!ruleSet}
            title={ruleSet ? undefined : t("apply.saveFirst")}
            onClick={() => setApplying(true)}>
            {t("apply.button")}
          </button>
        )}
      </div>

      {applying && ruleSet && (
        <ApplyToFields
          projectId={projectId}
          ruleSet={ruleSet}
          typeLabel={typeLabel}
          setNames={setNames}
          onDone={() => setApplying(false)}
        />
      )}

      {!ruleSet && <p className={styles.note}>{t("apply.saveFirst")}</p>}
      {ruleSet && usedBy.length === 0 && <p className={styles.note}>{t("usedBy.none")}</p>}

      {usedBy.length > 0 && (
        <ul className={styles.usage}>
          {usedBy.map((use) => {
            const label = `${use.dataTypeName}.${use.fieldName}`;
            return (
              <li key={use.fieldId} className={styles.usageRow}>
                <span className={styles.usageName} title={label}>
                  {label}
                </span>
                <a
                  className={styles.usageOpen}
                  href={ROUTES.projectDataTypeDetail(projectRef, use.dataTypeId)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("usedBy.openLabel", { name: use.dataTypeName })}>
                  {t("usedBy.open")}
                </a>
                <button
                  type="button"
                  className={styles.usageRemove}
                  aria-label={t("usedBy.removeLabel", { name: label })}
                  disabled={detach.isPending}
                  onClick={() => remove(use.fieldId, label)}>
                  {t("usedBy.remove")}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className={styles.note}>{t("usedBy.note")}</p>
    </section>
  );
}
