import { readProjectFolder } from '../../project-folder-db';
import { buildSpecPlanFiles } from './export-support';
import { previewPlugin, PreviewError } from '../../plugins/preview';
import { resolvePluginPath } from '../../plugins/sources';
import { findRun, readRuns, startRun, type RunRecord } from '../../spec/runs';
import { renderProjectToFolder } from '../../spec/render';
import { notFound, ok, type ApiRequest, type ApiResponse } from './respond';
import { failure, findLiveProject, type ProjectRow } from './support';

const HISTORY_LIMIT_MAX = 100;

// The run as the export page polls it; "ready" is a finished render into the folder.
function buildRunView(run: RunRecord) {
  return {
    id: run.id,
    projectId: run.projectId,
    status: run.status,
    ...(run.phase ? { phase: run.phase } : {}),
    ...(run.errorCode ? { errorCode: run.errorCode } : {}),
    startedAt: run.startedAt,
    ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
    pluginVersions: run.pluginVersions,
    ...(run.folder ? { folder: run.folder } : {}),
    ...(run.finishedAt ? { runOutput: { state: 'available' as const, logs: run.logs } } : {}),
  };
}

const toHistoryStatus = (status: RunRecord['status']): string => (status === 'ready' ? 'succeeded' : status);

// No archive: a run renders into the project folder, as genara pull does for a local project.
function buildHistoryEntry(run: RunRecord) {
  return {
    id: run.id,
    status: toHistoryStatus(run.status),
    actorUserId: 'local',
    ...(run.folder ? { folder: run.folder } : {}),
    ...(run.errorCode ? { errorCode: run.errorCode } : {}),
    pluginVersions: run.pluginVersions,
    ...(run.fileCount === undefined ? {} : { fileCount: run.fileCount }),
    steps: run.steps,
    log: run.log,
    startedAt: run.startedAt,
    ...(run.finishedAt ? { finishedAt: run.finishedAt } : {}),
  };
}

function buildHistoryPage(projectId: string, request: ApiRequest): ApiResponse {
  const all = readRuns().filter((run) => run.projectId === projectId);
  const counts = { all: all.length, queued: 0, running: 0, succeeded: 0, failed: 0, cancelled: 0 };
  for (const run of all) counts[toHistoryStatus(run.status) as 'queued' | 'running' | 'succeeded' | 'failed']++;
  const status = request.query.get('status');
  const filtered = status ? all.filter((run) => toHistoryStatus(run.status) === status) : all;
  const limit = Math.min(Math.max(Number(request.query.get('limit') ?? 10) || 10, 1), HISTORY_LIMIT_MAX);
  const start = Math.max(Number(request.query.get('cursor') ?? 0) || 0, 0);
  const page = filtered.slice(start, start + limit);
  return ok({
    runs: page.map(buildHistoryEntry),
    counts,
    actors: all.length > 0 ? [{ userId: 'local', runs: all.length }] : [],
    total: filtered.length,
    nextCursor: start + limit < filtered.length ? String(start + limit) : null,
  });
}

/** Starts a render run in the background; the page polls the run by id. */
export async function startExport(project: ProjectRow): Promise<ApiResponse> {
  const { run, done } = startRun(project.id);
  // The run records its own failure; nothing is left to reject.
  void done.catch(() => undefined);
  return { status: 202, body: { exportId: run.id } };
}

/** Renders into the folder and answers when done; what the dev loop's instant button calls. */
export async function runInstantExport(project: ProjectRow): Promise<ApiResponse> {
  const { run, done } = startRun(project.id);
  await done;
  const finished = findRun(run.id) ?? run;
  if (finished.status === 'failed') return failure(400, finished.errorCode ?? 'ERR_EXPORT_FAILED', { errors: finished.errors });
  return ok({ outputDir: finished.folder ?? (await readProjectFolder(project.id)), fileCount: finished.fileCount ?? 0 });
}

/** What a render would change in the folder, computed without writing. */
export async function readRenderPlan(project: ProjectRow): Promise<ApiResponse> {
  const result = await renderProjectToFolder(project.id, { dryRun: true });
  if (!result.ok && result.errors.length > 0) return failure(400, result.errors[0]!.startsWith('ERR_') ? result.errors[0]! : 'ERR_EXPORT_FAILED', { errors: result.errors });
  return ok(buildSpecPlanFiles(result));
}

async function handleProjectExportRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [key, area, tail] = request.segments;
  if (!key) return null;
  const project = await findLiveProject(key);
  if (!project) return notFound('ERR_PROJECT_NOT_FOUND');
  if (area === 'export' && request.method === 'POST') return tail === undefined ? startExport(project) : tail === 'instant' ? runInstantExport(project) : null;
  if (area === 'export' && tail === 'plan' && request.method === 'GET') return readRenderPlan(project);
  if (area === 'exports' && request.method === 'GET') return buildHistoryPage(project.id, request);
  return null;
}

/** The code-generator side of the UI: export runs, the render plan and the plugin preview, all against local folders. */
export async function handleGeneratorRoutes(request: ApiRequest): Promise<ApiResponse | null> {
  const [first, second, third] = request.segments;
  if (first === 'exports' && request.method === 'GET') {
    if (second === undefined) return ok(readRuns().map(buildRunView));
    const run = findRun(second);
    if (!run) return notFound('ERR_EXPORT_NOT_FOUND');
    if (third === undefined && request.segments.length === 2) return ok(buildRunView(run));
    return null;
  }
  if (first === 'plugins' && request.segments.length === 4 && request.segments[3] === 'preview' && request.method === 'GET') {
    try {
      return ok(await previewPlugin(await resolvePluginPath(`${second}/${third}`)));
    } catch (error) {
      if (error instanceof PreviewError) return failure(error.status, error.code);
      throw error;
    }
  }
  if (first === 'plugins') return null;
  return handleProjectExportRoutes(request);
}
