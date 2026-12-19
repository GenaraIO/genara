"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Modal, useModalContext } from "@/components/ui";
import { projectSlugSchema } from "@core/schemas/project";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { validate } from "@/utils/validation";
import { useProjectMutations } from "../../hooks";
import { useSlugAvailability, type SlugAvailabilityStatus } from "../../slugAvailability";
import ImpactNotice from "../ImpactNotice/ImpactNotice";
import { intlLocale, useT, type MessageKey } from "@/i18n";
import styles from "./ProjectGeneralSettings.module.scss";

// Mirrors project-service's SLUG_ALIAS_TTL_MS.
const REDIRECT_DAYS = 21;

const STATUS_TEXT: Partial<Record<SlugAvailabilityStatus, MessageKey<"project">>> = {
  checking: "slug.checking",
  available: "slug.available",
  taken: "slug.taken",
  error: "slug.error",
};

interface ChangeSlugModalProps {
  projectId: string;
  currentSlug: string;
  onChanged: (slug: string) => void;
}

export const redirectUntil = (now: Date) =>
  new Date(now.getTime() + REDIRECT_DAYS * 86_400_000).toLocaleDateString(intlLocale(), {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export default function ChangeSlugModal({
  projectId,
  currentSlug,
  onChanged,
}: ChangeSlugModalProps) {
  const t = useT("project");
  const tCommon = useT("common");
  const { close } = useModalContext();
  const { changeSlug } = useProjectMutations();
  const [slug, setSlug] = useState(currentSlug);
  const [error, setError] = useState<string>();
  const status = useSlugAvailability(projectId, slug, currentSlug);
  const until = redirectUntil(new Date());

  const submit = async () => {
    const result = validate(projectSlugSchema, { slug });
    if (!result.success) {
      setError(result.errors.slug);
      return;
    }
    const next = result.data.slug;
    try {
      await changeSlug.mutateAsync({ projectId, slug: next });
      toast.success(t("slug.changed"), { detail: t("slug.changedDetail", { date: until }) });
      close();
      onChanged(next);
    } catch (e) {
      const fieldErrors = apiFieldErrors(e);
      if (fieldErrors.slug) setError(fieldErrors.slug);
      // The tree answers a taken name with a plain code, not a field detail.
      else if (apiErrorCode(e) === "ERR_OWNERSHIP_SLUG_TAKEN") setError(apiErrorMessage(e));
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_UPDATE_FAILED"));
    }
  };

  const saving = changeSlug.isPending;
  const statusKey = STATUS_TEXT[status];
  const statusText = statusKey && t(statusKey);

  return (
    <Modal.Content className={styles.slugModal}>
      <Modal.Header>
        <div>
          <h2 className={styles.modalTitle}>{t("slug.title")}</h2>
          <p className={styles.modalDescription}>{t("slug.lead")}</p>
        </div>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body className={styles.modalBody}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="project-new-slug">
            {t("slug.new")}
          </label>
          <div className={`${styles.slugInput} ${error ? styles.slugInputError : ""}`}>
            <input
              id="project-new-slug"
              className={styles.slugInputField}
              value={slug}
              onChange={(event) => {
                setSlug(event.target.value);
                setError(undefined);
              }}
              autoComplete="off"
              spellCheck={false}
              disabled={saving}
              aria-invalid={!!error}
              aria-describedby="project-new-slug-help"
            />
            {statusText && (
              <span className={`${styles.slugStatus} ${styles[`slugStatus_${status}`] ?? ""}`}>
                {status === "available" && <Check size={12} />}
                {statusText}
              </span>
            )}
          </div>
          {error ? (
            <p className={styles.fieldError} role="alert">
              {error}
            </p>
          ) : (
            <p className={styles.help} id="project-new-slug-help">
              {t.rich("slug.help", { code: () => <code>{currentSlug}</code> })}
            </p>
          )}
        </div>

        <ImpactNotice title={t("slug.what")}>
          <ImpactNotice.Item title={t("slug.redirect", { days: REDIRECT_DAYS })}>
            {t("slug.redirectText", { date: until })}
          </ImpactNotice.Item>
          <ImpactNotice.Item title={t("slug.mcp")}>{t("slug.mcpText")}</ImpactNotice.Item>
          <ImpactNotice.Item title={t("slug.export")}>{t("slug.exportText")}</ImpactNotice.Item>
          <ImpactNotice.Item title={t("slug.tokens")}>{t("slug.tokensText")}</ImpactNotice.Item>
        </ImpactNotice>
      </Modal.Body>

      <Modal.Footer>
        <button className="secondary-button small-button" onClick={close} disabled={saving}>
          {tCommon("action.cancel")}
        </button>
        <button
          className="cta-button small-button"
          onClick={submit}
          disabled={saving || status !== "available"}>
          {saving ? t("slug.changing") : t("slug.title")}
        </button>
      </Modal.Footer>
    </Modal.Content>
  );
}
