"use client";

import { useState } from "react";
import { Textbox } from "@/components/ui";
import { EngineIcon, usePlugins } from "@/features/plugin";
import type { DocumentValidation, ResourceKind, ResourceResponse } from "@core/schemas/resource";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { DELETE_HINT, KIND_HINT, kindInfo, kindOf } from "../../kinds";
import { findEngine } from "../../engines";
import { useResourceMutations } from "../../hooks";
import KindMark from "../KindMark/KindMark";
import ValidationChoice from "../ValidationChoice/ValidationChoice";
import { useT } from "@/i18n";
import styles from "./ResourceSettings.module.scss";

type Props = { projectId: string; kind: ResourceKind; resource: ResourceResponse; onDelete: () => void };

export default function ResourceSettings({ projectId, kind, resource, onDelete }: Props) {
  const t = useT("database");
  const tCommon = useT("common");
  const { update } = useResourceMutations(projectId, kind);
  const [name, setName] = useState(resource.name);
  const [description, setDescription] = useState(resource.description ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const dirty = name.trim() !== resource.name || description.trim() !== (resource.description ?? "");

  const save = async () => {
    setFieldErrors({});
    try {
      const saved = await update.mutateAsync({
        id: resource.id,
        data: { name: name.trim(), description: description.trim() || null },
      });
      toast.success(t("settings.saved", { name: saved.name }));
    } catch (e) {
      const errors = apiFieldErrors(e);
      if (Object.keys(errors).length > 0) setFieldErrors(errors);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_DATABASE_SAVE_FAILED"));
    }
  };

  const saveValidation = async (validation: DocumentValidation) => {
    try {
      await update.mutateAsync({ id: resource.id, data: { name: resource.name, description: resource.description ?? null, validation } });
      toast.success(t("settings.validationSet", { level: t(`validation.${validation}`) }), {
        detail: t("settings.validationDetail"),
      });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_DATABASE_SAVE_FAILED"));
    }
  };

  return (
    <div className={styles.settings}>
      <section className={styles.section} aria-labelledby="settings-general">
        <div className={styles.sectionText}>
          <h2 id="settings-general" className={styles.sectionTitle}>
            {t("settings.general")}
          </h2>
          <p className={styles.hint}>{t("settings.nameHint")}</p>
        </div>
        <div className={styles.fields}>
          <Textbox.Root label={t("settings.name")} errorText={fieldErrors.name}>
            <Textbox.InputWrapper className="input-secondary" hasError={!!fieldErrors.name}>
              <Textbox.Input value={name} onChange={(event) => setName(event.target.value)} aria-invalid={!!fieldErrors.name} />
            </Textbox.InputWrapper>
          </Textbox.Root>
          <Textbox.Root label={t("settings.description")} isOptionalLabel errorText={fieldErrors.description}>
            <Textbox.TextArea rows={3} className="input-secondary" value={description} onChange={(event) => setDescription(event.target.value)} />
          </Textbox.Root>
          <div className={styles.actions}>
            <button
              type="button"
              className="secondary-button medium-button"
              disabled={!dirty || update.isPending}
              onClick={() => {
                setName(resource.name);
                setDescription(resource.description ?? "");
                setFieldErrors({});
              }}>
              {t("settings.reset")}
            </button>
            <button type="button" className="cta-button medium-button" disabled={!dirty || !name.trim() || update.isPending} onClick={save}>
              {update.isPending ? tCommon("action.saving") : tCommon("action.saveChanges")}
            </button>
          </div>
        </div>
      </section>

      <KindSections projectId={projectId} resource={resource} busy={update.isPending} onValidation={saveValidation} />

      <section className={styles.section} aria-labelledby="settings-danger">
        <div className={styles.sectionText}>
          <h2 id="settings-danger" className={styles.sectionTitle}>
            {t("settings.deleteDatabase")}
          </h2>
          <p className={styles.hint}>{t(DELETE_HINT[kindOf(resource)])}</p>
        </div>
        <div className={styles.fields}>
          <button type="button" className={styles.deleteButton} onClick={onDelete}>
            {t("settings.deleteName", { name: resource.name })}
          </button>
        </div>
      </section>
    </div>
  );
}

type KindSectionsProps = { projectId: string; resource: ResourceResponse; busy: boolean; onValidation: (value: DocumentValidation) => void };

function KindSections({ projectId, resource, busy, onValidation }: KindSectionsProps) {
  const t = useT("database");
  const plugins = usePlugins(projectId);
  const databaseKind = kindOf(resource);
  const info = kindInfo(databaseKind);
  const engine = findEngine(plugins.data ?? [], { id: resource.id, kind: databaseKind });
  return (
    <>
      <section className={styles.section} aria-labelledby="settings-kind">
        <div className={styles.sectionText}>
          <h2 id="settings-kind" className={styles.sectionTitle}>
            {t("settings.kind")}
          </h2>
          <p className={styles.hint}>{t(KIND_HINT[databaseKind])}</p>
        </div>
        <div className={styles.fields}>
          <div className={styles.valueRow}>
            <KindMark kind={databaseKind} />
            <span className={styles.valueName}>{info.name}</span>
            <span className={styles.badge}>{t("settings.fixed")}</span>
          </div>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="settings-engine">
        <div className={styles.sectionText}>
          <h2 id="settings-engine" className={styles.sectionTitle}>
            {t("settings.engine")}
          </h2>
          <p className={styles.hint}>{t("settings.engineHint")}</p>
        </div>
        <div className={styles.fields}>
          {engine ? (
            <div className={styles.valueRow}>
              <EngineIcon engineId={engine.id} mark={engine.mark} size={14} />
              <span className={styles.valueName}>{engine.name}</span>
            </div>
          ) : (
            <p className={styles.hint}>{t("settings.engineNone")}</p>
          )}
        </div>
      </section>

      {databaseKind === "collection" && (
        <section className={styles.section} aria-labelledby="settings-validation">
          <div className={styles.sectionText}>
            <h2 id="settings-validation" className={styles.sectionTitle}>
              {t("settings.validation")}
            </h2>
            <p className={styles.hint}>{t("settings.validationHint")}</p>
          </div>
          <div className={styles.fields}>
            <ValidationChoice value={resource.validation ?? "strict"} onChange={onValidation} disabled={busy} />
          </div>
        </section>
      )}
    </>
  );
}
