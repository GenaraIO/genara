"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Checkbox, Modal, useModalContext } from "@/components/ui";
import { duplicateProjectSchema, type DuplicateProjectInput } from "@core/schemas/project";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { projectRef, ROUTES } from "@/utils/routes";
import { validate, type FieldErrors } from "@/utils/validation";
import { useProjectMutations } from "../../hooks";
import type { ProjectResponse } from "../../types";
import { useT } from "@/i18n";
import styles from "./DuplicateProjectModal.module.scss";

interface DuplicateProjectModalProps {
  project: ProjectResponse | null;
  onClose: () => void;
}

export default function DuplicateProjectModal({ project, onClose }: DuplicateProjectModalProps) {
  return (
    <Modal open={project !== null} onOpenChange={(open) => !open && onClose()}>
      {project && <DuplicateProjectContent project={project} />}
    </Modal>
  );
}

function Option({
  label,
  detail,
  checked,
  disabled,
  onChange,
  children,
}: {
  label: string;
  detail: string;
  checked: boolean;
  disabled?: boolean;
  onChange?: (checked: boolean) => void;
  children?: ReactNode;
}) {
  return (
    <li className={styles.option}>
      <Checkbox className={styles.optionLabel}>
        <Checkbox.Input
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange?.(event.target.checked)}
        />
        <Checkbox.Indicator />
        <span className={styles.optionText}>
          <span className={styles.optionTitle}>{label}</span>
          <span className={styles.optionDetail}>{detail}</span>
        </span>
      </Checkbox>
      {children}
    </li>
  );
}

function DuplicateProjectContent({ project }: { project: ProjectResponse }) {
  const t = useT("project");
  const tCommon = useT("common");
  const router = useRouter();
  const { close } = useModalContext();
  const { duplicate } = useProjectMutations();
  // Not "(Copy)": parentheses are outside the characters a project name may hold.
  const [name, setName] = useState(`${project.name} Copy`);
  const [slug, setSlug] = useState(`${project.slug}-copy`);
  const [workflows, setWorkflows] = useState(true);
  const [variables, setVariables] = useState(true);
  const [variableValues, setVariableValues] = useState(true);
  const [repository, setRepository] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const busy = duplicate.isPending;

  const clearError = (field: string) =>
    setErrors((prev) => {
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const submit = async () => {
    const input: DuplicateProjectInput = {
      name,
      slug,
      workflows,
      variables: !variables ? "none" : variableValues ? "values" : "keys",
      repository,
    };
    const result = validate(duplicateProjectSchema, input);
    if (!result.success) {
      setErrors(result.errors);
      return;
    }
    try {
      const copy = await duplicate.mutateAsync({ projectId: project.id, data: result.data });
      close();
      toast.success(t("dup.created", { name: copy.name }));
      router.push(ROUTES.project(projectRef(copy.slug)));
    } catch (e) {
      const fieldErrors = apiFieldErrors(e);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_DUPLICATE_FAILED"));
    }
  };

  return (
    <Modal.Content className={styles.dialog}>
      <Modal.Header>
        <div>
          <h2 className={styles.title}>{t("dup.title", { name: project.name })}</h2>
          <p className={styles.description}>{t("dup.lead")}</p>
        </div>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body className={styles.body}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="duplicate-name">
            {t("dup.name")}
          </label>
          <input
            id="duplicate-name"
            className={`${styles.input} ${errors.name ? styles.inputError : ""}`}
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              clearError("name");
            }}
            disabled={busy}
            aria-invalid={Boolean(errors.name)}
          />
          {errors.name && (
            <p className={styles.fieldError} role="alert">
              {errors.name}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="duplicate-slug">
            {t("dup.slug")}
          </label>
          <div className={`${styles.slugInput} ${errors.slug ? styles.inputError : ""}`}>
            <input
              id="duplicate-slug"
              className={styles.slugField}
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                clearError("slug");
              }}
              autoComplete="off"
              spellCheck={false}
              disabled={busy}
              aria-invalid={Boolean(errors.slug)}
            />
          </div>
          {errors.slug && (
            <p className={styles.fieldError} role="alert">
              {errors.slug}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <span className={styles.label}>{t("dup.what")}</span>
          <ul className={styles.options}>
            <Option
              label={t("dup.spec")}
              detail={t("dup.specDetail")}
              checked
              disabled
            />
            <Option
              label={t("dup.workflows")}
              detail={t("dup.workflowsDetail")}
              checked={workflows}
              disabled={busy}
              onChange={setWorkflows}
            />
            <Option
              label={t("dup.variables")}
              detail={t("dup.variablesDetail")}
              checked={variables}
              disabled={busy}
              onChange={setVariables}>
              {variables && (
                <ul className={styles.nested}>
                  <Option
                    label={t("dup.values")}
                    detail={t("dup.valuesDetail")}
                    checked={variableValues}
                    disabled={busy}
                    onChange={setVariableValues}
                  />
                </ul>
              )}
            </Option>
            <Option
              label={t("dup.repository")}
              detail={t("dup.repositoryDetail")}
              checked={repository}
              disabled={busy}
              onChange={setRepository}
            />
          </ul>
        </div>
      </Modal.Body>

      <Modal.Footer>
        <button type="button" className="secondary-button small-button" onClick={close} disabled={busy}>
          {tCommon("action.cancel")}
        </button>
        <button
          type="button"
          className="cta-button small-button"
          onClick={submit}
          disabled={busy || !name.trim() || !slug.trim()}>
          {busy ? t("dup.duplicating") : t("dup.submit")}
        </button>
      </Modal.Footer>
    </Modal.Content>
  );
}
