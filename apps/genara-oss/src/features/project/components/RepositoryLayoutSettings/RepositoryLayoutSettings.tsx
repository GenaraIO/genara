"use client";

import { useServices } from "@/features/service";
import { useT } from "@/i18n";
import styles from "./RepositoryLayoutSettings.module.scss";

interface RepositoryLayoutSettingsProps {
  projectId: string;
  projectSlug: string;
}

export default function RepositoryLayoutSettings({
  projectId,
  projectSlug,
}: RepositoryLayoutSettingsProps) {
  const t = useT("project");
  const { data: services = [] } = useServices(projectId);

  return (
    <div className={styles.options} role="radiogroup" aria-label={t("layout.label")}>
      <button
        type="button"
        role="radio"
        aria-checked={true}
        className={`${styles.option} ${styles.optionSelected}`}>
        <span className={styles.radio} aria-hidden="true" />
        <span className={styles.optionBody}>
          <span className={styles.optionName}>{t("layout.monorepo")}</span>
          <span className={styles.optionDesc}>
            {services.length === 1 ? t("layout.one") : t("layout.all", { count: services.length })}
          </span>
          <span className={styles.tree} aria-hidden="true">
            <span>{projectSlug}/</span>
            <span className={styles.treeChild}>services/</span>
            <span className={styles.treeChild}>deployment-config/</span>
            <span className={styles.treeChild}>README.md</span>
          </span>
        </span>
      </button>

      <button type="button" role="radio" aria-checked={false} disabled className={styles.option}>
        <span className={styles.radio} aria-hidden="true" />
        <span className={styles.optionBody}>
          <span className={styles.optionName}>
            {t("layout.polyrepo")} <span className={styles.soon}>{t("layout.soon")}</span>
          </span>
          <span className={styles.optionDesc}>{t("layout.polyrepoText")}</span>
        </span>
      </button>

      <button
        type="button"
        role="radio"
        aria-checked={false}
        disabled
        className={`${styles.option} ${styles.optionInline}`}>
        <span className={styles.radio} aria-hidden="true" />
        <span className={styles.optionName}>{t("layout.mixed")}</span>
        <span className={styles.optionDesc}>{t("layout.mixedText")}</span>
        <span className={styles.soon}>{t("layout.soon")}</span>
      </button>
    </div>
  );
}
