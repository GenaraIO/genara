import axios from "axios";
import { axiosWrapper } from "@/api/apiHelper";
import { applyDevDataSource, assertResolvedPath } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { getPublicEnv } from "@/config/runtimeEnv";
import { apiErrorMessage, apiFailure } from "@/utils/apiError";

const exportAxios = axios.create({
  withCredentials: true,
  allowAbsoluteUrls: false,
});
// Generation lives in code-generator-service; project-service only owns the spec data.
exportAxios.interceptors.request.use((config) => {
  assertResolvedPath(config.url);
  config.baseURL = getPublicEnv().CODE_GENERATOR_URL;
  return applyDevDataSource(config, "CODE_GENERATOR_URL");
});

function parseFilename(disposition: string | undefined, fallback: string): string {
  if (!disposition) return fallback;
  const match = /filename="?([^"]+)"?/.exec(disposition);
  return match?.[1] ?? fallback;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}

export interface DownloadOutcome {
  error: string | null;
  code?: string;
}

// Direct axios, not axiosWrapper: needs the headers, and errors arrive as blobs apiFailure reads.
async function download(endpoint: string, fallbackName: string): Promise<DownloadOutcome> {
  try {
    const response = await exportAxios.get<Blob>(endpoint, { responseType: "blob" });
    const filename = parseFilename(response.headers["content-disposition"], fallbackName);
    triggerDownload(response.data, filename);
    return { error: null };
  } catch (error) {
    const { message, code } = await apiFailure(error, "ERR_EXPORT_FAILED");
    return { error: message, code };
  }
}

export const EXPORT_PHASES = [
  "spec",
  "contributions",
  "template",
  "generate",
  "format",
  "package",
] as const;
export type ExportPhase = (typeof EXPORT_PHASES)[number];
export type ExportStatus = "queued" | "running" | "ready" | "failed" | "cancelled";

export interface ExportRun {
  id: string;
  projectId: string;
  status: ExportStatus;
  phase?: ExportPhase;
  filename?: string;
  byteSize?: number;
  errorCode?: string;
  startedAt: string;
  finishedAt?: string;
  /** What this run was built from. */
  specHash?: string;
  pluginVersions?: Record<string, string>;
  /** What the plugins logged, kept for an hour after the run; only on a finished export. */
  runOutput?:
    | { state: "available"; logs: Record<string, string[]>; crashed?: string; stderr?: string }
    | { state: "expired" };
}

export const HISTORY_STATUS_FILTERS = ["succeeded", "failed", "cancelled"] as const;
export type ExportHistoryStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface ExportStep {
  phase: string;
  ms: number;
  status: "done" | "failed";
}

// Structured, never prose: the wording is ours, nothing the server said reaches the user.
export type ExportLogLine = (
  | { kind: "service"; name: string }
  | { kind: "plugin"; source: string; version: string }
  | { kind: "wrote"; source: string; files: number; paths: string[] }
  | { kind: "idle"; source: string }
  | { kind: "packed"; files: number; bytes: number; checksum?: string }
  | {
      kind: "pushed";
      source: string;
      ref: string;
      commit: string;
      files: number;
      pullRequest?: string;
    }
  | { kind: "unchanged"; source: string; ref: string }
  | { kind: "conflict"; source: string; path: string }
  | { kind: "skipped"; source: string; missing: string[] }
  | { kind: "resolved"; source: string; version: string; neededBy: string[] }
  | { kind: "failed"; source: string; code: string }
) & { phase?: string };

export interface ExportHistoryEntry {
  id: string;
  status: ExportHistoryStatus;
  actorUserId: string;
  actorTokenName?: string;
  filename?: string;
  byteSize?: number;
  archiveExpired: boolean;
  errorCode?: string;
  /** Plugin id → version. */
  pluginVersions?: Record<string, string>;
  fileCount?: number;
  checksum?: string;
  steps?: ExportStep[];
  log?: ExportLogLine[];
  startedAt: string;
  finishedAt?: string;
}

export interface ExportHistoryActor {
  userId: string;
  runs: number;
}

export interface ExportHistoryCounts {
  all: number;
  queued: number;
  running: number;
  succeeded: number;
  failed: number;
  cancelled: number;
}

export interface ExportHistoryPage {
  runs: ExportHistoryEntry[];
  counts: ExportHistoryCounts;
  /** Everyone who has ever exported this project — the options of the people filter. */
  actors: ExportHistoryActor[];
  total: number;
  nextCursor: string | null;
}

export interface ExportHistoryQuery {
  status?: ExportHistoryStatus;
  /** Empty or absent means everyone. */
  actors?: string[];
  cursor?: string;
  limit?: number;
}

async function start(
  endpoint: string,
  body?: unknown,
): Promise<{ error: string | null; exportId: string | null }> {
  const [error, result] = await axiosWrapper.post<{ exportId: string }>(
    exportAxios,
    endpoint,
    body,
  );

  if (error) return { error: apiErrorMessage(error, "ERR_EXPORT_FAILED"), exportId: null };
  return { error: null, exportId: result.exportId };
}

export const startProjectExport = (projectId: string) =>
  start(API_ENDPOINTS.EXPORT.START_PROJECT(projectId));

const isGone = (error: Error | undefined): boolean =>
  axios.isAxiosError(error) && error.response?.status === 404;

// Throws so react-query stops polling on failure; a 404 is `null`, a gone record the poller ends on.
export async function fetchExportRun(exportId: string): Promise<ExportRun | null> {
  const [error, run] = await axiosWrapper.get<ExportRun>(
    exportAxios,
    API_ENDPOINTS.EXPORT.STATUS(exportId),
  );
  if (isGone(error)) return null;
  if (error) throw new Error(apiErrorMessage(error, "ERR_EXPORT_FAILED"));
  return run;
}

// A running export's id lives only in the tab that started it; after a reload this is the way back.
export async function fetchExportRuns(): Promise<ExportRun[]> {
  const [error, runs] = await axiosWrapper.get<ExportRun[]>(exportAxios, API_ENDPOINTS.EXPORT.LIST);
  if (error) throw new Error(apiErrorMessage(error, "ERR_EXPORT_FAILED"));
  return runs;
}

// Everybody's runs on the PROJECT, not just the caller's: the server checks it with permission-service.
export async function fetchExportHistory(
  projectId: string,
  query: ExportHistoryQuery = {},
): Promise<ExportHistoryPage> {
  const [error, page] = await axiosWrapper.get<ExportHistoryPage>(
    exportAxios,
    API_ENDPOINTS.EXPORT.HISTORY(projectId),
    {
      params: {
        ...(query.status ? { status: query.status } : {}),
        ...(query.actors?.length ? { actor: query.actors.join(",") } : {}),
        ...(query.cursor === undefined ? {} : { cursor: query.cursor }),
        ...(query.limit === undefined ? {} : { limit: query.limit }),
      },
    },
  );
  if (error) throw new Error(apiErrorMessage(error, "ERR_EXPORT_FAILED"));
  return page;
}

// fallbackName applies without Content-Disposition, so the file still reads by the project's slug.
export const downloadExportArchive = (exportId: string, fallbackName: string) =>
  download(API_ENDPOINTS.EXPORT.DOWNLOAD(exportId), fallbackName);
