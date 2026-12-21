"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { Select, Tabs } from "@/components/ui";
import { resolveErrorText, useT } from "@/i18n";
import { formatAbsoluteDateTime, formatRelativeTime } from "@/utils/dateTime/time-formater";
import styles from "./ExportHistoryTable.module.scss";
import {
  HISTORY_STATUS_FILTERS,
  type ExportHistoryCounts,
  type ExportHistoryEntry,
  type ExportHistoryStatus,
} from "../../api";
import { useExportHistory } from "../../hooks";
import ExportRunModal from "../ExportRunModal/ExportRunModal";
import {
  describeActor,
  describeDestination,
  formatDuration,
} from "../../history";

export interface ExportHistoryTableProps {
  projectId: string;
  /** Service id → name as the project calls them now; the fallback for a run without a snapshot. */
  projectLabel: string;
}

const countFor = (counts: ExportHistoryCounts | undefined, status: ExportHistoryStatus): number =>
  counts?.[status] ?? 0;

export default function ExportHistoryTable({
  projectId,
  projectLabel,
}: ExportHistoryTableProps) {
  const t = useT("export");
  const [status, setStatus] = useState<ExportHistoryStatus | "all">("all");
  const [actors, setActors] = useState<string[]>([]);
  const [opened, setOpened] = useState<ExportHistoryEntry | null>(null);

  const {
    runs,
    counts,
    actors: people,
    total,
    isLoading,
    stale,
    error,
    hasMore,
    loadingMore,
    loadMore,
  } = useExportHistory(projectId, {
    ...(status === "all" ? {} : { status }),
    ...(actors.length > 0 ? { actors } : {}),
  });

  const actorOptions = people.map((person) => ({
    value: person.userId,
    label: t("actor.you"),
    hint: `${person.runs}`,
  }));

  return (
    <div className={styles.history}>
      <div className={styles.toolbar}>
        <Tabs value={status} onValueChange={(value) => setStatus(value as ExportHistoryStatus | "all")}>
          <Tabs.List label={t("history.filterStatus")} size="sm">
            <Tabs.Tab value="all">
              {t("history.all")}{" "}
              <Tabs.Count>{counts?.all ?? 0}</Tabs.Count>
            </Tabs.Tab>
            {HISTORY_STATUS_FILTERS.map((value) => (
              <Tabs.Tab key={value} value={value}>
                {t(`status.${value}`)}{" "}
                <Tabs.Count>{countFor(counts, value)}</Tabs.Count>
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>

        <Select.Root className={styles.filter}>
          <Select.Input
            ariaLabel={t("history.filterPerson")}
            values={actors}
            onValuesChange={setActors}
            options={actorOptions}
            maxVisibleChips={1}
            placeholder={t("history.anyone")}>
            <Select.Options emptyText={t("history.nobody")} />
          </Select.Input>
        </Select.Root>

        <p className={styles.retention}>{t("history.retention")}</p>
      </div>

      {error ? (
        <p className={styles.error}>{error}</p>
      ) : isLoading ? (
        <p className={styles.empty}>{t("history.loading")}</p>
      ) : runs.length === 0 ? (
        <p className={styles.empty}>
          {status === "all" && actors.length === 0
            ? t("history.empty")
            : t("history.noMatch")}
        </p>
      ) : (
        <table className={`${styles.table} ${stale ? styles.tableStale : ""}`} aria-busy={stale}>
          <thead>
            <tr>
              <th className={styles.statusColumn}>{t("history.status")}</th>
              <th>{t("history.what")}</th>
              <th>{t("history.where")}</th>
              <th>{t("history.by")}</th>
              <th className={styles.numeric}>{t("history.time")}</th>
              <th>{t("history.when")}</th>
              <th aria-label={t("history.open")} />
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const duration = formatDuration(run);
              return (
                <tr
                  key={run.id}
                  className={styles.row}
                  onClick={() => setOpened(run)}
                  title={t("openRun")}>
                  <td>
                    <span
                      className={`${styles.pill} ${styles[run.status]}`}
                      title={
                        run.status === "failed" && run.errorCode
                          ? resolveErrorText(run.errorCode, undefined, "ERR_EXPORT_FAILED")
                          : undefined
                      }>
                      {t(`status.${run.status}`)}
                    </span>
                  </td>
                  <td className={styles.what}>{projectLabel}</td>
                  <td className={styles.where}>{describeDestination(run)}</td>
                  <td className={styles.by}>{describeActor(run)}</td>
                  <td className={`${styles.numeric} ${styles.duration}`}>{duration ?? "—"}</td>
                  <td>
                    <time
                      className={styles.when}
                      dateTime={run.startedAt}
                      title={formatAbsoluteDateTime(run.startedAt)}>
                      {formatRelativeTime(run.startedAt)}
                    </time>
                  </td>
                  <td className={styles.actionCell}>
                    {/* The row carries the click; this is the same thing for a keyboard. */}
                    <button
                      type="button"
                      className={styles.open}
                      aria-label={t("openRun")}
                      onClick={() => setOpened(run)}>
                      <ChevronRight size={16} aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {opened && (
        <ExportRunModal
          run={opened}
          projectLabel={projectLabel}
          onClose={() => setOpened(null)}
        />
      )}

      {runs.length > 0 && (
        <footer className={styles.footer}>
          <span>{t("history.showing", { shown: runs.length, total })}</span>
          {hasMore && (
            <button
              type="button"
              className={styles.loadMore}
              onClick={() => loadMore()}
              disabled={loadingMore}>
              {loadingMore ? t("loading") : t("history.loadMore")}
            </button>
          )}
        </footer>
      )}
    </div>
  );
}
