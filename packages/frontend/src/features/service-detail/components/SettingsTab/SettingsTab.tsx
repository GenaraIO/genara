"use client";

import { useState } from "react";
import { Textbox } from "@/components/ui";
import { DeleteServiceDialog, useServiceMutations } from "@/features/service";
import { createServiceSchema } from "@core/schemas/service";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { withLeadingSlash } from "@/utils/urlPath";
import { fieldLimits } from "@/utils/validation";
import { useAppRouter, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import styles from "./SettingsTab.module.scss";

const LIMITS = fieldLimits(createServiceSchema.shape);

type SettingsField = "name" | "baseUrl" | "description";

type Props = { view: ServiceView; projectId: string; projectRef: ProjectRef };

export default function SettingsTab({ view, projectId, projectRef }: Props) {
  const t = useT("serviceDetail");
  const { service, usedBy } = view;
  const { update } = useServiceMutations(projectId);
  const router = useAppRouter();
  const [shown, setShown] = useState<Record<SettingsField, string>>({
    name: service.name,
    baseUrl: service.baseUrl ?? "",
    description: service.description ?? "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState(false);

  const errorFor = (key: SettingsField) => errors[key];
  const dirty =
    shown.name !== service.name ||
    shown.baseUrl !== (service.baseUrl ?? "") ||
    shown.description !== (service.description ?? "");

  const change = (key: SettingsField, value: string) => setShown((current) => ({ ...current, [key]: value }));

  const resetLocal = () => {
    setShown({ name: service.name, baseUrl: service.baseUrl ?? "", description: service.description ?? "" });
    setErrors({});
  };

  const save = async () => {
    setErrors({});
    try {
      await update.mutateAsync({
        id: service.id,
        data: {
          name: shown.name.trim(),
          // A PATCH keeps what it does not receive, so an emptied field is sent empty.
          description: shown.description.trim(),
          baseUrl: shown.baseUrl.trim() || null,
        },
      });
      toast.success(translate("serviceDetail", "settings.saved", { name: shown.name.trim() }));
    } catch (e) {
      const fieldErrors = apiFieldErrors(e);
      if (Object.keys(fieldErrors).length > 0) setErrors(fieldErrors);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_SERVICE_UPDATE_FAILED"));
    }
  };

  return (
    <div className={styles.settings}>
      {deleting && (
        <DeleteServiceDialog
          projectId={projectId}
          service={service}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.toProjectServices(projectRef)}
        />
      )}

      <div className={styles.settingsRow}>
        <Textbox.Root label={t("settings.name")} errorText={errorFor("name")}>
          <Textbox.InputWrapper className="input-secondary" hasError={!!errorFor("name")}>
            <Textbox.Input
              value={shown.name}
              onChange={(event) => change("name", event.target.value)}
              aria-invalid={!!errorFor("name")}
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.name} />
        </Textbox.Root>
        <Textbox.Root label={t("settings.basePath")} isOptionalLabel errorText={errorFor("baseUrl")}>
          <Textbox.InputWrapper className="input-secondary" hasError={!!errorFor("baseUrl")}>
            <Textbox.Input
              value={shown.baseUrl}
              placeholder="/api/orders"
              className={styles.monoInput}
              onChange={(event) => change("baseUrl", withLeadingSlash(event.target.value))}
              aria-invalid={!!errorFor("baseUrl")}
            />
          </Textbox.InputWrapper>
          <Textbox.Counter limit={LIMITS.baseUrl} />
        </Textbox.Root>
      </div>

      <Textbox.Root label={t("settings.description")} isOptionalLabel errorText={errorFor("description")}>
        <Textbox.TextArea
          rows={4}
          className="input-secondary"
          placeholder={t("settings.descriptionPlaceholder")}
          value={shown.description}
          onChange={(event) => change("description", event.target.value)}
        />
        <Textbox.Counter limit={LIMITS.description} />
      </Textbox.Root>

      {dirty && (
        <div className={styles.settingsActions}>
          <button type="button" className="secondary-button medium-button" onClick={resetLocal}>
            {t("settings.cancel")}
          </button>
          <button
            type="button"
            className="cta-button medium-button"
            disabled={!shown.name.trim() || update.isPending}
            onClick={save}>
            {update.isPending ? t("settings.saving") : t("settings.save")}
          </button>
        </div>
      )}

      <div className={styles.danger}>
        <span className={styles.dangerText}>
          {usedBy.length ? t("settings.dependents", { count: usedBy.length }) : t("settings.noDependents")}
        </span>
        <button type="button" className={styles.dangerButton} onClick={() => setDeleting(true)}>
          {t("settings.delete")}
        </button>
      </div>
    </div>
  );
}
