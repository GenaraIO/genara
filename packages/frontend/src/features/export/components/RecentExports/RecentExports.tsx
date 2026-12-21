"use client";

import { useState } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { formatAbsoluteDateTime, formatRelativeTime } from "@/utils/dateTime/time-formater";
import { useT } from "@/i18n";
import styles from "./RecentExports.module.scss";
import { describeDestination } from "../../history";
import type { ExportHistoryEntry } from "../../api";
import { useExportHistory } from "../../hooks";
import ExportRunModal from "../ExportRunModal/ExportRunModal";

export interface RecentExportsProps {
  projectId: string;
  projectLabel: string;
  /** Opens the full history — the page owns the tabs, so it decides what that means. */
  onShowAll: () => void;
}

const SHOWN = 5;

/** What the rail will look like, greyed out — the shape tells more than a sentence alone. */
function EmptyRail() {
  const t = useT("export");
  return (
    <div className={styles.emptyState}>
      <div className={styles.ghost} aria-hidden="true">
        <div className={styles.ghostRow}>
          <RefreshCw size={13} className={styles.ghostIcon} />
          <span className={styles.ghostBody}>
            <span className={styles.ghostLine}>
              <span>{t("recent.firstExport")}</span>
            </span>
            <span className={styles.ghostMeta}>{t("recent.waiting")}</span>
          </span>
        </div>
        {[0, 1].map((index) => (
          <div key={index} className={`${styles.ghostRow} ${styles.ghostFaint}`}>
            <RefreshCw size={13} className={styles.ghostIcon} />
            <span>…</span>
          </div>
        ))}
      </div>

      <h4 className={styles.emptyTitle}>{t("recent.emptyTitle")}</h4>
      <p className={styles.emptyBody}>{t("recent.emptyBody")}</p>
    </div>
  );
}

export default function RecentExports({
  projectId,
  projectLabel,
  onShowAll,
}: RecentExportsProps) {
  const t = useT("export");
  // Same query key the history tab starts on, so switching tabs costs no second request.
  const [opened, setOpened] = useState<ExportHistoryEntry | null>(null);
  const { runs, isLoading } = useExportHistory(projectId);
  const recent = runs.slice(0, SHOWN);

  return (
    <aside className={styles.rail} aria-label={t("recent.title")}>
      <header className={styles.head}>
        <h3 className={styles.title}>{t("recent.title")}</h3>
        <button type="button" className={styles.allLink} onClick={onShowAll}>
          {t("recent.all")}
        </button>
      </header>

      {isLoading ? (
        <p className={styles.empty}>{t("loading")}</p>
      ) : recent.length === 0 ? (
        <EmptyRail />
      ) : (
        <ul className={styles.list}>
          {recent.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                className={styles.row}
                onClick={() => setOpened(run)}
                aria-label={t("openRun")}>
                <span
                  className={`${styles.dot} ${styles[run.status]}`}
                  aria-label={t(`status.${run.status}`)}
                  role="img"
                />
                <span className={styles.body}>
                  <span className={styles.line}>
                    <span className={styles.what}>{projectLabel}</span>
                  </span>
                  <span className={styles.meta}>
                    {describeDestination(run)}
                    {" · "}
                    <time dateTime={run.startedAt} title={formatAbsoluteDateTime(run.startedAt)}>
                      {formatRelativeTime(run.startedAt)}
                    </time>
                  </span>
                </span>
                <ChevronRight size={14} className={styles.chevron} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {opened && (
        <ExportRunModal
          run={opened}
          projectLabel={projectLabel}
          onClose={() => setOpened(null)}
        />
      )}

      {recent.length > 0 && (
        <p className={styles.footnote}>
          {t("recent.footnote")}
        </p>
      )}
    </aside>
  );
}
