"use client";

import { useCallback, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { ConfirmDialog, LoadingScreen, type SelectOption } from "@/components/ui";
import { useDataTypes, useFieldTypeOptions } from "@/features/data-type";
import { useT } from "@/i18n";
import { apiErrorMessage } from "@/utils/apiError";
import type { ProjectRef } from "@/utils/routes";
import { useRuleSets } from "../../hooks";
import { isSameFieldType, NEW_RULE_SET } from "../../model";
import RuleSetEditor from "../RuleSetEditor/RuleSetEditor";
import RuleSetList from "../RuleSetList/RuleSetList";
import styles from "./RuleSetsTab.module.scss";

type RuleSetsTabProps = {
  projectId: string;
  projectRef: ProjectRef;
  /** A set id, `new` for an unsaved one, or null for the first set. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

const PREFERRED_TYPE = "string";

// Rules apply to values, so another data type is no target for a set.
function useRuleSetTypeOptions(projectId: string): SelectOption[] {
  const { typeOptions } = useFieldTypeOptions(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  return useMemo(() => {
    const names = new Set(dataTypes.map((dataType) => dataType.name));
    return typeOptions.filter((option) => !names.has(option.value));
  }, [typeOptions, dataTypes]);
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  const t = useT("ruleSets");
  return (
    <div className={styles.empty}>
      <h2 className={styles.emptyTitle}>{t("empty.title")}</h2>
      <p className={styles.emptyText}>{t("empty.text")}</p>
      <button type="button" className="cta-button medium-button" onClick={onCreate}>
        <Plus size={16} aria-hidden />
        {t("empty.action")}
      </button>
    </div>
  );
}

export default function RuleSetsTab({
  projectId,
  projectRef,
  selectedId,
  onSelect,
}: RuleSetsTabProps) {
  const t = useT("ruleSets");
  const { data: sets = [], isLoading, error } = useRuleSets(projectId);
  const typeOptions = useRuleSetTypeOptions(projectId);
  const [dirty, setDirty] = useState(false);
  const [pending, setPending] = useState<string | null | undefined>(undefined);

  const isCreating = selectedId === NEW_RULE_SET;
  const selected = isCreating ? undefined : (sets.find((set) => set.id === selectedId) ?? sets[0]);
  const setNames = useMemo(() => new Map(sets.map((set) => [set.id, set.name])), [sets]);
  const defaultType =
    typeOptions.find((option) => option.value === PREFERRED_TYPE)?.value ??
    typeOptions[0]?.value ??
    PREFERRED_TYPE;

  const formatType = useCallback(
    (type: string) =>
      typeOptions.find((option) => isSameFieldType(option.value, type))?.label ?? type,
    [typeOptions],
  );

  // Leaving a set with unsaved edits asks first; the edits would be gone otherwise.
  const select = (id: string | null) => {
    if (dirty) return setPending(id);
    onSelect(id);
  };

  const discardAndGo = () => {
    setDirty(false);
    onSelect(pending ?? null);
    setPending(undefined);
  };

  if (isLoading) return <LoadingScreen message={t("loading")} />;
  if (error) return <p className={styles.error}>{apiErrorMessage(error)}</p>;
  if (sets.length === 0 && !isCreating)
    return <EmptyState onCreate={() => onSelect(NEW_RULE_SET)} />;

  return (
    <div className={styles.layout}>
      {pending !== undefined && (
        <ConfirmDialog
          title={t("discard.title")}
          message={t("discard.message")}
          confirmLabel={t("discard.confirm")}
          onCancel={() => setPending(undefined)}
          onConfirm={discardAndGo}
        />
      )}
      <aside className={styles.listColumn}>
        <RuleSetList
          sets={sets}
          selectedId={selected?.id ?? null}
          isCreating={isCreating}
          formatType={formatType}
          onSelect={select}
          onCreate={() => select(NEW_RULE_SET)}
        />
      </aside>
      <div className={styles.editorColumn}>
        <RuleSetEditor
          key={selected?.id ?? NEW_RULE_SET}
          projectId={projectId}
          projectRef={projectRef}
          ruleSet={selected}
          typeOptions={typeOptions}
          defaultType={defaultType}
          setNames={setNames}
          onCreated={(id) => {
            setDirty(false);
            onSelect(id);
          }}
          onDeleted={() => {
            setDirty(false);
            onSelect(null);
          }}
          onDirtyChange={setDirty}
        />
      </div>
    </div>
  );
}
