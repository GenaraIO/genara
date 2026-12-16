"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  fetchExportHistory,
  fetchExportRun,
  fetchExportRuns,
  startProjectExport,
  EXPORT_PHASES,
  type ExportHistoryStatus,
  type ExportPhase,
  type ExportRun,
} from "./api";
import { errorText, resolveErrorText, translate, useT, type Translate } from "@/i18n";

const phaseLabel = (phase: ExportPhase): string => translate("export", `phase.${phase}`);

/** Fast enough to feel live, slow enough for a Redis read. */
const POLL_INTERVAL_MS = 2_000;

const LIST_INTERVAL_MS = 10_000;

const isRunning = (run: ExportRun): boolean => run.status === "queued" || run.status === "running";

/** The caller's own exports, newest first — how a page re-finds its running export after a reload. */
export function useExportRuns() {
  const { data } = useQuery({
    queryKey: qk.exportRuns,
    queryFn: fetchExportRuns,
    refetchInterval: LIST_INTERVAL_MS,
  });
  return data ?? [];
}

export const HISTORY_PAGE_SIZE = 10;

export interface ExportHistoryFilter {
  status?: ExportHistoryStatus;
  actors?: string[];
}

export function useExportHistory(projectId: string, filter: ExportHistoryFilter = {}) {
  const query = useInfiniteQuery({
    queryKey: qk.exportHistory(
      projectId,
      filter.status ?? "all",
      [...(filter.actors ?? [])].sort().join(",") || "anyone",
    ),
    queryFn: ({ pageParam }) =>
      fetchExportHistory(projectId, {
        ...filter,
        ...(pageParam === undefined ? {} : { cursor: pageParam }),
        limit: HISTORY_PAGE_SIZE,
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    enabled: Boolean(projectId),
    // A switched filter starts with no data; without this the table flashes "Loading".
    placeholderData: keepPreviousData,
    // Only while one page is loaded: a refetch renews EVERY loaded page, one request each per tick.
    refetchInterval: (query) =>
      (query.state.data?.pages.length ?? 1) > 1 ? false : LIST_INTERVAL_MS,
  });

  const pages = query.data?.pages ?? [];
  const latest = pages[pages.length - 1];

  return {
    runs: pages.flatMap((page) => page.runs),
    // From the newest page: the counters move while older pages stay as they were fetched.
    counts: pages[0]?.counts,
    actors: pages[0]?.actors ?? [],
    total: latest?.total ?? 0,
    isLoading: query.isPending,
    /** Showing the previous filter's rows while this one loads. */
    stale: query.isPlaceholderData,
    error: query.error instanceof Error ? query.error.message : null,
    hasMore: query.hasNextPage,
    loadingMore: query.isFetchingNextPage,
    loadMore: () => query.fetchNextPage(),
  };
}

export function describeRun(run: ExportRun): string {
  if (run.status === "ready") return translate("export", "run.ready");
  if (run.status === "cancelled") return translate("export", "run.cancelled");
  if (run.status === "failed")
    return resolveErrorText(run.errorCode, undefined, "ERR_EXPORT_FAILED");
  return run.phase ? phaseLabel(run.phase) : translate("export", "run.queued");
}

/** Newest still running export for this target; a finished one is downloaded from the history, not here. */
export function adoptableRun(runs: ExportRun[], projectId: string): ExportRun | undefined {
  return runs.find((run) => run.projectId === projectId && isRunning(run));
}

export interface ExportRunView {
  label: string;
  /** 0…1 along the ordered phases; `undefined` when nothing is running. */
  progress: number | undefined;
  run: ExportRun | undefined;
  busy: boolean;
  error: string | null;
  start: () => Promise<void>;
}

/** An export as a process: `start` creates it and its status is polled until it ends. */
export function useExportRun(
  begin: () => Promise<{ error: string | null; exportId: string | null }>,
  adopted?: ExportRun,
): ExportRunView {
  const t = useT("export");
  const [exportId, setExportId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  // In a ref, not the deps: callers inside a .map() over services cannot memoise `begin`.
  const beginRef = useRef(begin);
  useEffect(() => {
    beginRef.current = begin;
  }, [begin]);

  // This tab's own start wins over the adopted run, so a fresh click is never shadowed by it.
  const activeId = exportId ?? adopted?.id ?? null;

  const { data: run, error: pollError } = useQuery({
    queryKey: qk.exportRun(activeId ?? undefined),
    queryFn: () => fetchExportRun(activeId!),
    enabled: Boolean(activeId),
    initialData: activeId && activeId === adopted?.id ? adopted : undefined,
    refetchInterval: (query) => {
      const current = query.state.data;
      // `null` is a record that is gone — an end state, not a reason to keep asking.
      if (current === null) return false;
      const status = current?.status;
      return status === "ready" || status === "failed" || status === "cancelled"
        ? false
        : POLL_INTERVAL_MS;
    },
  });

  const start = useCallback(async () => {
    setStarting(true);
    setStartError(null);
    setExportId(null);

    const { error, exportId: id } = await beginRef.current();
    if (error) setStartError(error);
    else setExportId(id);

    setStarting(false);
  }, []);

  // `null` = record gone; otherwise the last known phase keeps the button spinning forever.
  const gone = run === null;
  const busy = starting || run?.status === "queued" || run?.status === "running";

  return {
    label: labelOf(t, starting, run),
    progress: progressOf(run),
    run: run ?? undefined,
    busy,
    error:
      startError ??
      (gone ? errorText("ERR_EXPORT_NOT_FOUND") : null) ??
      (run?.status === "failed"
        ? resolveErrorText(run.errorCode, undefined, "ERR_EXPORT_FAILED")
        : null) ??
      (pollError instanceof Error ? pollError.message : null),
    start,
  };
}

function labelOf(t: Translate<"export">, starting: boolean, run: ExportRun | null | undefined): string {
  if (starting) return t("button.starting");
  if (!run || run.status === "ready") return t("button.export");
  if (run.status === "failed" || run.status === "cancelled") return t("button.retry");
  return run.phase ? t(`phase.${run.phase}`) : t("run.queued");
}

// Phases only move forward, which makes a determinate bar honest; queued without a phase shows empty.
function progressOf(run: ExportRun | null | undefined): number | undefined {
  if (!run) return undefined;
  if (run.status === "ready") return 1;
  if (run.status !== "queued" && run.status !== "running") return undefined;
  if (!run.phase) return 0;
  return (EXPORT_PHASES.indexOf(run.phase) + 1) / EXPORT_PHASES.length;
}

export const exportRunStarters = { startProjectExport };
