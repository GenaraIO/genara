import { CONFLICT_HINT, DiskStore, OverlayStore, syncFolder, type FileChange, type FileDiff, type OpenMethods } from '@genara-io/sync';
import { fetchSync } from '../../../packages/cli-kit/src/platform';
import { CliError, EXIT } from '../../../packages/core/src/errors';
import { backendOf, findProjectRoot, requireCredentials, requirePlatformProject, requireProjectState } from '../../../packages/core/src/config';
import { formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import type { PluginWarning } from '../../../packages/core/src/plugins/plugin-warnings';
import { DRY_RUN_LOG, PULL_LOG, writePullLog } from './pull-log';
import { runStudioJson } from '../../../packages/cli-kit/src/studio-link';
import { formatPaths } from '../../../packages/cli-kit/src/group-lines';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { allowFormatCommands, formatHints, readFormatSetup, type FormatCommand } from '../../../packages/core/src/sync/formatter';

export type RunOutcome = { changed: number; written: string[]; deleted: string[]; merged: string[]; conflicts: string[]; methods?: OpenMethods[]; changes?: Omit<FileChange, 'diff'>[]; log?: string; dryRun?: true; diffs?: FileDiff[] };

export type PullOptions = {
  /** Says what the pull would change, and writes nothing but its log. */
  dryRun?: boolean;
};

/** What one pull changed, from either backend: the lines below and the JSON of --json are the same for both. */
type Applied = { written: string[]; deleted: string[]; merged: string[]; conflicts: string[]; methods?: OpenMethods[]; changes?: FileChange[] };

/** What a pull said beside its files: what the formatter needs (printed), the warnings and the lines of the plugins (in the log). */
type Said = { hints?: string[]; warnings?: PluginWarning[]; logs?: Record<string, string[]> };

const formatMethods = (methods: OpenMethods[], pick: (entry: OpenMethods) => string[]): string[] =>
  methods.flatMap((entry) => (pick(entry).length === 0 ? [] : [`  ${entry.path}: ${pick(entry).join(', ')}`]));

/** Where the work goes on after a pull: the methods without logic, those the model changed below it, and the commands of a new app. */
export function listNextSteps(methods: OpenMethods[], written: string[]): string[] {
  const added = formatMethods(methods, (entry) => entry.added);
  const changed = formatMethods(methods, (entry) => entry.changed);
  // The folder of an app, services/<app>, from the path of one of its files.
  const apps = [...new Set(methods.map(({ path }) => path.split('/').slice(0, 2).join('/')))].filter((app) => written.includes(`${app}/package.json`));
  return [
    ...(added.length > 0 ? ['next: write the logic of the new methods', ...added] : []),
    ...(changed.length > 0 ? ['next: look at these methods, the model changed what they take, return or call', ...changed] : []),
    ...apps.map((app) => `${app}/package.json has the commands to build, run and test`),
  ];
}

/** How many lines came and went in a file, ` +5 -1`; nothing for a file that is new. */
const formatCounts = (change?: FileChange): string => (change ? `${change.added ? ` +${change.added}` : ''}${change.removed ? ` -${change.removed}` : ''}` : '');

/** The JSON of a pull: how many lines changed, not which; those are in the files. */
const buildOutcome = ({ written, deleted, merged, conflicts, methods = [], changes = [] }: Applied, log: string): RunOutcome =>
  ({ changed: written.length + deleted.length, written, deleted, merged, conflicts, methods, changes: changes.map(({ path, added, removed }) => ({ path, added, removed })), log });

/** The written files that are not listed as merged: the new ones, and the others with how many lines changed. */
function sortWritten(result: Applied): { fresh: string[]; edited: string[]; countOf: (path: string) => string } {
  const changes = new Map((result.changes ?? []).map((change) => [change.path, change]));
  const countOf = (path: string): string => formatCounts(changes.get(path));
  const written = result.written.filter((path) => !result.merged.includes(path));
  // An older local-workspace does not say what changed, so no file of it is called new.
  const isNew = (path: string): boolean => result.changes !== undefined && !changes.has(path);
  return { fresh: written.filter(isNew), edited: written.filter((path) => !isNew(path)).map((path) => `${path}${countOf(path)}`), countOf };
}

/**
 * The lines of a pull: each file once with how many lines changed (a merged file is written too, and listed as merged;
 * many share a line per folder), the count, where the details are, then the next steps.
 */
export function printOutcome(root: string, result: Applied, said: Said = {}): RunOutcome {
  const { fresh, edited, countOf } = sortWritten(result);
  for (const line of formatPaths(fresh)) console.log(`  new       ${line}`);
  for (const line of formatPaths(edited)) console.log(`  written   ${line}`);
  for (const line of formatPaths(result.deleted)) console.log(`  deleted   ${line}`);
  for (const path of result.merged) console.log(`  merged    ${path}${countOf(path)} (your edits kept)`);
  // An earlier run's .rej still counts: the clash is open until genara resolve, or a person, removes it.
  for (const path of result.conflicts) console.log(`  conflict  ${path} (see ${path}.rej)`);
  const changed = result.written.length + result.deleted.length;
  console.log(`${changed || 'nothing'} changed${result.conflicts.length ? `, ${result.conflicts.length} conflict(s)` : ''}`);
  if (result.conflicts.length > 0) console.log(CONFLICT_HINT);
  for (const line of writePullLog(root, PULL_LOG, said)) console.log(line);
  for (const line of [...(said.hints ?? []), ...listNextSteps(result.methods ?? [], result.written)]) console.log(line);
  return buildOutcome(result, PULL_LOG);
}

/** The lines of a dry run: each file and what would happen to it, then the count. The diffs, in no file yet, are in the JSON. */
export function printPlan(root: string, result: Applied, diffs: FileDiff[], said: Said = {}): RunOutcome {
  const { deleted, merged, conflicts } = result;
  const clashes = new Set(diffs.filter((entry) => entry.clash).map((entry) => entry.path));
  const { fresh, edited, countOf } = sortWritten(result);
  for (const line of formatPaths(fresh)) console.log(`  would add       ${line}`);
  for (const line of formatPaths(edited)) console.log(`  would write     ${line}`);
  for (const line of formatPaths(deleted)) console.log(`  would delete    ${line}`);
  for (const path of merged) console.log(`  would merge     ${path}${countOf(path)} (your edits kept)`);
  for (const path of conflicts) console.log(clashes.has(path) ? `  would conflict  ${path} (your version would stay)` : `  conflict        ${path} (open since an earlier pull, see ${path}.rej)`);
  const changed = result.written.length + deleted.length;
  console.log(`${changed || 'nothing'} would change${conflicts.length ? `, ${conflicts.length} conflict(s)` : ''} (--dry-run)`);
  for (const line of [...writePullLog(root, DRY_RUN_LOG, said), ...(said.hints ?? [])]) console.log(line);
  return { ...buildOutcome(result, DRY_RUN_LOG), dryRun: true, diffs };
}

// A new SQL migration of any plugin, and one line of the block it opens with when it loses data (the form of Prisma).
const MIGRATION_FILE = /\/migrations\/[^/]+\/migration\.sql$/;
const LOSS_LINE = /^  - (You are about to drop .+)$/gm;

/** What the new migrations drop for good. The platform sends no plugin logs, so the files themselves say it. */
export function listDataLosses(created: string[], read: (path: string) => string | null): PluginWarning[] {
  return created
    .filter((path) => MIGRATION_FILE.test(path))
    .flatMap((path) => {
      const sql = read(path) ?? '';
      const block = sql.startsWith('/*\n  Warnings:\n') ? sql.slice(0, sql.indexOf('*/')) : '';
      return [...block.matchAll(LOSS_LINE)].map((match) => ({ message: `${path}: ${match[1]} Copy what you need above that statement before the migration runs.` }));
    });
}

/** One sync of a cloud project: the server diffs the spec of the last sync against the current one, the edits land on disk (syncFolder of the engine). */
export async function runOnce(root: string, options: PullOptions = {}): Promise<RunOutcome> {
  const credentials = requireCredentials();
  const state = requirePlatformProject(root);
  const overlay = options.dryRun ? new OverlayStore(new DiskStore(root)) : undefined;
  const store = overlay ?? new DiskStore(root);
  const result = await syncFolder({
    root,
    store,
    requestSync: (previousSpec) => fetchSync(credentials, state.platformProjectId, previousSpec, state.serviceIds),
    format: readFormatSetup(root),
  });
  const said = { hints: formatHints(result), warnings: listDataLosses(result.created, (path) => store.read(path)) };
  return overlay ? printPlan(root, result, overlay.listDiffs(), said) : printOutcome(root, result, said);
}

/** The answer of `genara studio render-project --json`: the render of a local project into its folder. */
type LocalRender = Applied & { ok: boolean; errors: string[]; logs: Record<string, string[]>; hints?: string[]; warnings?: PluginWarning[]; diffs?: FileDiff[] };

type RenderLocal = (projectId: string, dryRun: boolean) => Promise<{ code: number; answer: LocalRender | null }>;

const renderLocal: RenderLocal = (projectId, dryRun) => runStudioJson<LocalRender>(['render-project', '--project', projectId, ...(dryRun ? ['--plan'] : [])]);

/**
 * One sync of a local project: local-workspace renders it from the local database into its folder, the same way the
 * platform's render lands (edits kept, clashes left open). What the plugins said goes into the log; a render that
 * failed prints it.
 */
export async function runLocalOnce(root: string, render: RenderLocal = renderLocal, options: PullOptions = {}): Promise<RunOutcome> {
  const state = requireProjectState(root);
  const { code, answer } = await render(state.projectId, options.dryRun === true);
  if (!answer) throw new CliError('render_failed', `local-workspace could not render the project (exit code ${code})`, 'See the messages above; `genara doctor` checks the installation.');
  const result = putWarningsFirst(answer);
  // The error names what failed; a render with conflicts still lists its files, and fails after them.
  if (!result.ok && result.conflicts.length === 0) {
    for (const line of [...formatWarnings(result.warnings), ...Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`))]) console.log(line);
    throw buildRenderError(result);
  }
  return options.dryRun ? printPlan(root, result, result.diffs ?? [], result) : printOutcome(root, result, result);
}

/** One pull of the folder's project, by its backend: the platform for a cloud project, the local database for a local one. */
export function pullOnce(root: string, options: PullOptions = {}): Promise<RunOutcome> {
  return backendOf(requireProjectState(root)) === 'local' ? runLocalOnce(root, renderLocal, options) : runOnce(root, options);
}

/** The folder of the project this one belongs to, as git finds its repository; the folder itself when none is linked. */
export const findPullRoot = (cwd = process.cwd()): string => findProjectRoot(cwd) ?? cwd;

/** Asks once whether the format commands of .genara/project.json may run here; without `ask` they stay blocked. */
export async function confirmFormatCommands(root: string, ask?: (commands: FormatCommand[]) => Promise<boolean>): Promise<void> {
  const setup = readFormatSetup(root);
  if (setup.allowed || !ask) return;
  if (await ask(setup.declared)) allowFormatCommands(setup.declared);
}

/** The exit code of a dry run: whether a pull would change something, without reading its lines. */
export const pickPlanExit = ({ changed, conflicts }: RunOutcome): number => (changed + conflicts.length > 0 ? EXIT.wouldChange : EXIT.ok);

/** Conflicts stay as `.rej` files; the run then ends with the conflict exit code. */
export function assertNoConflicts(outcome: RunOutcome): void {
  if (outcome.conflicts.length === 0) return;
  throw new CliError('conflict', `${outcome.conflicts.length} file(s) conflict; your version stayed there`, 'See each place with `genara conflicts`, finish it with `genara resolve <file> --take <n>`, `--theirs` or `--mine`, then run again.');
}

export async function runCommand(root: string): Promise<RunOutcome> {
  const outcome = await pullOnce(root);
  assertNoConflicts(outcome);
  return outcome;
}
