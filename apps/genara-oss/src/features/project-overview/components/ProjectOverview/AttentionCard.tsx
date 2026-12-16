"use client";

import Link from "next/link";
import { CircleAlert, Download, TriangleAlert } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT } from "@/i18n";
import type { AttentionItem } from "../../overview";
import OverviewCard from "./OverviewCard";
import styles from "./ProjectOverview.module.scss";

function AttentionRow({ item, projectRef }: { item: AttentionItem; projectRef: ProjectRef }) {
  const t = useT("overview");
  switch (item.kind) {
    case "variables":
      return (
        <div className={styles.attentionRow}>
          <TriangleAlert size={13} className={styles.iconWarning} aria-hidden />
          <span className={styles.attentionText}>
            {item.count === 1
              ? t.rich(
                  "attention.noValue",
                  { subject: (chunks) => <span className={styles.subject}>{chunks}</span> },
                  { key: item.key },
                )
              : t("attention.variables", { count: item.count })}
          </span>
          <Link
            href={
              item.count === 1
                ? ROUTES.projectEnvironmentVariable(projectRef, item.key)
                : ROUTES.projectEnvironmentVariables(projectRef)
            }
            className={styles.attentionAction}>
            {t("attention.set")}
          </Link>
        </div>
      );
    case "export-failed":
      return (
        <div className={styles.attentionRow}>
          <CircleAlert size={13} className={styles.iconError} aria-hidden />
          <span className={styles.attentionText}>{t("attention.exportFailed")}</span>
          <Link href={ROUTES.projectExport(projectRef)} className={styles.attentionAction}>
            {t("attention.retry")}
          </Link>
        </div>
      );
    case "descriptions":
      return (
        <div className={styles.attentionRow}>
          <TriangleAlert size={13} className={styles.iconWarning} aria-hidden />
          <span className={styles.attentionText}>
            {t("attention.descriptions", { count: item.count })}
          </span>
          <Link href={ROUTES.projectEndpoints(projectRef)} className={styles.attentionAction}>
            {t("attention.review")}
          </Link>
        </div>
      );
    case "plugins":
      return (
        <div className={styles.attentionRow}>
          <Download size={13} className={styles.iconUpdate} aria-hidden />
          <span className={styles.attentionText}>
            {item.count === 1
              ? t("attention.available", { name: item.name, version: item.version })
              : t("attention.updates", { count: item.count })}
          </span>
          <Link
            href={
              item.count === 1
                ? ROUTES.projectPlugin(projectRef, item.pluginId)
                : ROUTES.projectPlugins(projectRef)
            }
            className={styles.attentionAction}>
            {t("attention.update")}
          </Link>
        </div>
      );
  }
}

export default function AttentionCard({ items, projectRef }: { items: AttentionItem[]; projectRef: ProjectRef }) {
  const t = useT("overview");
  return (
    <OverviewCard label={t("attention.title")}>
      <OverviewCard.Header title={t("attention.title")} count={items.length} />
      {items.length === 0 ? (
        <p className={styles.quiet}>{t("attention.nothing")}</p>
      ) : (
        items.map((item) => <AttentionRow key={item.kind} item={item} projectRef={projectRef} />)
      )}
    </OverviewCard>
  );
}
