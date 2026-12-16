import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { getDb } from '../db';
import { SpecExportError } from './export';
import { renderProjectToFolder, type RenderToFolderOptions, type RenderToFolderResult } from './render';

export type RunLogLine =
  | { kind: 'plugin'; source: string; version: string; phase?: string }
  | { kind: 'wrote'; source: string; files: number; paths: string[]; phase?: string }
  | { kind: 'idle'; source: string; phase?: string }
  | { kind: 'conflict'; source: string; path: string; phase?: string }
  | { kind: 'failed'; source: string; code: string; phase?: string };

export type RunRecord = {
  id: string;
  projectId: string;
  status: 'queued' | 'running' | 'ready' | 'failed';
  phase?: string;
  errorCode?: string;
  errors: string[];
  startedAt: string;
  finishedAt?: string;
  fileCount?: number;
  folder?: string;
  steps: { phase: string; ms: number; status: 'done' | 'failed' }[];
  log: RunLogLine[];
  logs: Record<string, string[]>;
  pluginVersions: Record<string, string>;
};

const KEPT_RUNS = 200;

const runsFile = (): string => path.join(process.env.GENARA_DATA_DIR ?? path.join(homedir(), '.genara', 'data'), 'export-runs.json');

export function readRuns(): RunRecord[] {
  if (!existsSync(runsFile())) return [];
  try {
    return JSON.parse(readFileSync(runsFile(), 'utf8')) as RunRecord[];
  } catch {
    return [];
  }
}

function saveRun(run: RunRecord): void {
  const others = readRuns().filter((entry) => entry.id !== run.id);
  mkdirSync(path.dirname(runsFile()), { recursive: true });
  writeFileSync(runsFile(), JSON.stringify([run, ...others].slice(0, KEPT_RUNS)), 'utf8');
}

export const findRun = (id: string): RunRecord | undefined => readRuns().find((run) => run.id === id);

const toFileCount = (result: RenderToFolderResult): number => result.written.length + result.merged.length;

function buildLog(result: RenderToFolderResult, pluginVersions: Record<string, string>): RunLogLine[] {
  const lines: RunLogLine[] = Object.entries(pluginVersions).map(([source, version]) => ({ kind: 'plugin', source, version, phase: 'contributions' }));
  if (result.errors.length > 0) lines.push({ kind: 'failed', source: 'generate', code: 'ERR_EXPORT_FAILED', phase: 'generate' });
  else if (result.written.length + result.merged.length === 0) lines.push({ kind: 'idle', source: 'project', phase: 'package' });
  else lines.push({ kind: 'wrote', source: 'project', files: toFileCount(result), paths: [...result.written, ...result.merged].slice(0, 200), phase: 'package' });
  for (const file of result.conflicts) lines.push({ kind: 'conflict', source: 'project', path: file, phase: 'package' });
  return lines;
}

async function readPinnedVersions(projectId: string): Promise<Record<string, string>> {
  const rows = await getDb().pluginInstallation.findMany({ where: { project_id: projectId, enabled: true } });
  return Object.fromEntries(rows.map((row) => [row.plugin_id, row.version]));
}

async function executeRun(run: RunRecord, options: RenderToFolderOptions): Promise<void> {
  const started = Date.now();
  let result: RenderToFolderResult | null = null;
  let thrown: string | null = null;
  try {
    run.phase = 'spec';
    saveRun(run);
    run.pluginVersions = await readPinnedVersions(run.projectId);
    run.phase = 'generate';
    saveRun(run);
    result = await renderProjectToFolder(run.projectId, options);
  } catch (error) {
    thrown = error instanceof SpecExportError ? error.message : error instanceof Error ? error.message : String(error);
    run.errorCode = error instanceof SpecExportError ? error.code : 'ERR_EXPORT_FAILED';
  }
  const failed = thrown !== null || !result || !result.ok;
  const messages = thrown ? [thrown] : (result?.errors ?? []);
  run.status = failed ? 'failed' : 'ready';
  run.errors = messages;
  run.phase = failed ? run.phase : 'package';
  run.finishedAt = new Date().toISOString();
  run.steps = [{ phase: 'generate', ms: Date.now() - started, status: failed ? 'failed' : 'done' }];
  if (result) {
    run.logs = result.logs;
    run.fileCount = toFileCount(result);
    run.folder = result.folder;
    run.log = buildLog(result, run.pluginVersions);
    if (!run.errorCode && failed) run.errorCode = result.conflicts.length > 0 ? 'ERR_EXPORT_CONFLICT' : (result.errors[0]?.startsWith('ERR_') ? result.errors[0] : 'ERR_EXPORT_FAILED');
  } else run.log = [{ kind: 'failed', source: 'spec', code: run.errorCode ?? 'ERR_EXPORT_FAILED', phase: 'spec' }];
  saveRun(run);
}

/** Starts a render into the project folder; the returned record is saved and updated as the run goes. */
export function startRun(projectId: string, options: RenderToFolderOptions = {}): { run: RunRecord; done: Promise<void> } {
  const run: RunRecord = { id: randomUUID(), projectId, status: 'running', errors: [], startedAt: new Date().toISOString(), steps: [], log: [], logs: {}, pluginVersions: {} };
  saveRun(run);
  return { run, done: executeRun(run, options) };
}
