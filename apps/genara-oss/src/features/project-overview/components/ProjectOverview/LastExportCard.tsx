"use client";

import Link from "next/link";
import type { ExportHistoryEntry } from "@/features/export";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { formatRelativeTime } from "@/utils/dateTime/time-formater";
import OverviewCard from "./OverviewCard";
import styles from "./ProjectOverview.module.scss";

const STATUS_CLASS: Record<ExportHistoryEntry["status"], string> = {
  succeeded: styles.statusSucceeded,
  failed: styles.statusFailed,
  running: styles.statusRunning,
  queued: styles.statusRunning,
  cancelled: styles.statusCancelled,
};

export default function LastExportCard({
  run,
  serviceCount,
  projectRef,
}: {
  run: ExportHistoryEntry | undefined;
  serviceCount: number;
  projectRef: ProjectRef;
}) {
  const t = useT("overview");
  const status = run ? STATUS_CLASS[run.status] : undefined;

  return (
    <OverviewCard label={t("export.title")}>
      <OverviewCard.Header title={t("export.title")}>
        <Link href={ROUTES.projectExport(projectRef)} className={styles.cardAction}>
          {t("export.all")}
        </Link>
      </OverviewCard.Header>

      {!run || !status ? (
        <OverviewCard.Empty
          title={t("export.never")}
          text={serviceCount === 0 ? t("export.needsService") : t("export.hint")}
        />
      ) : (
        <div className={styles.exportBody}>
          <span className={styles.exportLine}>
            <span className={`${styles.statusDot} ${status}`} aria-hidden />
            <span className={styles.exportLabel}>
              {t("export.whole")}
            </span>
            <span className={styles.time}>{formatRelativeTime(run.finishedAt ?? run.startedAt)}</span>
          </span>
          <span className={styles.exportDetail}>{t(`export.status.${run.status}`)}</span>
        </div>
      )}
    </OverviewCard>
  );
}
