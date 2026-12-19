"use client";

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { FieldConstraints } from "@genara-io/model";
import { Select, Textbox, type SelectOption } from "@/components/ui";
import {
  findApplicableConstraints,
  findNewPatternIssue,
  listPatternIssues,
  ValidationSection,
} from "@/features/data-type";
import { usePluginDeclarationContributors } from "@/features/plugin";
import { errorText, translate, useT } from "@/i18n";
import { createRuleSetSchema } from "@core/schemas/rule-set";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import type { ProjectRef } from "@/utils/routes";
import { fieldLimits, validate, type FieldErrors } from "@/utils/validation";
import { useRuleSetMutations } from "../../hooks";
import DeleteRuleSetDialog from "../DeleteRuleSetDialog/DeleteRuleSetDialog";
import type { RuleSet } from "../../types";
import { buildForm, buildPatch, buildPayload, isFormChanged, type RuleSetForm } from "./form";
import RuleSetUsage from "./RuleSetUsage";
import SuggestNames from "./SuggestNames";
import styles from "./RuleSetEditor.module.scss";

type RuleSetEditorProps = {
  projectId: string;
  projectRef: ProjectRef;
  ruleSet: RuleSet | undefined;
  typeOptions: SelectOption[];
  defaultType: string;
  setNames: Map<string, string>;
  onCreated: (id: string) => void;
  onDeleted: () => void;
  onDirtyChange: (dirty: boolean) => void;
};

const limits = fieldLimits(createRuleSetSchema.shape);

// A name the project already has is the name field's fault, not the page's.
function readSaveErrors(e: unknown): FieldErrors | null {
  if (apiErrorCode(e) === "ERR_RULE_SET_NAME_TAKEN")
    return { name: errorText("ERR_RULE_SET_NAME_TAKEN") };
  const fieldErrors = apiFieldErrors(e);
  return Object.keys(fieldErrors).length > 0 ? fieldErrors : null;
}

export default function RuleSetEditor({
  projectId,
  projectRef,
  ruleSet,
  typeOptions,
  defaultType,
  setNames,
  onCreated,
  onDeleted,
  onDirtyChange,
}: RuleSetEditorProps) {
  const t = useT("ruleSets");
  const [baseline, setBaseline] = useState(() => buildForm(ruleSet, defaultType));
  const [form, setForm] = useState(baseline);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { create, update } = useRuleSetMutations(projectId);
  const contributors = usePluginDeclarationContributors(projectId);
  const dirty = isFormChanged(form, baseline);
  const usedCount = ruleSet?.usedBy.length ?? 0;
  const typeLabel =
    typeOptions.find((option) => option.value === form.fieldType)?.label ?? form.fieldType;
  const saving = create.isPending || update.isPending;

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const change = (patch: Partial<RuleSetForm>) => setForm((current) => ({ ...current, ...patch }));

  const handleError = (e: unknown) => {
    const fieldErrors = readSaveErrors(e);
    if (fieldErrors) setErrors(fieldErrors);
    else toast.error(apiErrorMessage(e, "ERR_CLIENT_RULE_SET_SAVE_FAILED"));
  };

  const settle = (saved: RuleSet) => {
    const next = buildForm(saved, defaultType);
    setBaseline(next);
    setForm(next);
  };

  const save = () => {
    const payload = buildPayload(form);
    const checked = validate(createRuleSetSchema, payload);
    if (!checked.success) return setErrors(checked.errors);
    if (findNewPatternIssue(payload.constraints.pattern, ruleSet?.constraints.pattern)) {
      return setErrors({ constraints: translate("dataTypeFields", "pattern.rejected") });
    }
    setErrors({});
    if (!ruleSet) {
      return create.mutate(payload, {
        onSuccess: (created) => {
          toast.success(translate("ruleSets", "toast.created", { name: created.name }));
          settle(created);
          onCreated(created.id);
        },
        onError: handleError,
      });
    }
    update.mutate(
      { id: ruleSet.id, data: buildPatch(ruleSet, payload) },
      {
        onSuccess: (saved) => {
          toast.success(translate("ruleSets", "toast.saved", { name: saved.name }));
          settle(saved);
        },
        onError: handleError,
      },
    );
  };


  const options = typeOptions.some((option) => option.value === form.fieldType)
    ? typeOptions
    : [...typeOptions, { value: form.fieldType, label: form.fieldType }];

  return (
    <section className={styles.editor} aria-label={t("editor.label")}>
      {confirmDelete && ruleSet && (
        <DeleteRuleSetDialog
          projectId={projectId}
          ruleSet={{ id: ruleSet.id, name: ruleSet.name, usedCount }}
          onClose={() => setConfirmDelete(false)}
          onDeleted={onDeleted}
        />
      )}

      <div className={styles.basics}>
        <Textbox.Root label={t("editor.name")} errorText={errors.name}>
          <Textbox.InputWrapper hasError={!!errors.name}>
            <Textbox.Input
              value={form.name}
              maxLength={limits.name}
              placeholder={t("editor.namePlaceholder")}
              onChange={(event) => change({ name: event.target.value })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
        <Select label={t("editor.type")} errorText={errors.fieldType}>
          <Select.Input
            value={form.fieldType}
            onValueChange={(fieldType) => change({ fieldType })}
            options={options}
            disabled={usedCount > 0}
            hasError={!!errors.fieldType}>
            <Select.Search placeholder={t("editor.typeSearch")}>
              <Select.Counter />
            </Select.Search>
            <Select.Options />
          </Select.Input>
          {usedCount > 0 && <Select.Helper>{t("editor.typeLocked")}</Select.Helper>}
        </Select>
        <Textbox.Root label={t("editor.description")} errorText={errors.description}>
          <Textbox.InputWrapper hasError={!!errors.description}>
            <Textbox.Input
              value={form.description}
              maxLength={limits.description}
              placeholder={t("editor.descriptionPlaceholder")}
              onChange={(event) => change({ description: event.target.value })}
            />
          </Textbox.InputWrapper>
        </Textbox.Root>
      </div>

      <div className={styles.body}>
        <div className={styles.rules}>
          <ValidationSection
            fieldId={ruleSet?.id ?? "new-rule-set"}
            constraints={form.constraints}
            typeLabel={typeLabel}
            applicable={findApplicableConstraints(form.fieldType, false, contributors)}
            issues={listPatternIssues(form.constraints)}
            error={errors.constraints}
            readOnly={false}
            onChange={(constraints) =>
              change({ constraints: constraints as FieldConstraints | null })
            }
          />
        </div>
        <div className={styles.side}>
          <RuleSetUsage
            projectId={projectId}
            projectRef={projectRef}
            ruleSet={ruleSet}
            typeLabel={typeLabel}
            setNames={setNames}
          />
          <SuggestNames
            setName={form.name.trim() || t("list.new")}
            enabled={form.suggestOn}
            names={form.suggestNames}
            onToggle={(suggestOn) => change({ suggestOn })}
            onChange={(suggestNames) => change({ suggestNames })}
          />
        </div>
      </div>

      <footer className={styles.footer}>
        {ruleSet && (
          <button
            type="button"
            className={styles.deleteButton}
            onClick={() => setConfirmDelete(true)}>
            <Trash2 size={14} aria-hidden />
            {t("footer.delete")}
          </button>
        )}
        {usedCount > 0 && dirty && (
          <span className={styles.footerNote}>{t("footer.linked", { count: usedCount })}</span>
        )}
        {dirty && <span className={styles.unsaved}>{t("footer.unsaved")}</span>}
        <span className={styles.spacer} />
        <button
          type="button"
          className="secondary-button medium-button"
          disabled={!dirty || saving}
          onClick={() => {
            setErrors({});
            setForm(baseline);
          }}>
          {t("footer.discard")}
        </button>
        <button
          type="button"
          className="cta-button medium-button"
          disabled={!dirty || saving}
          onClick={save}>
          {ruleSet ? t("footer.save") : t("footer.create")}
        </button>
      </footer>
    </section>
  );
}
