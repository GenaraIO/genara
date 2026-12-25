import { CONFLICT_HINT, syncFolder } from '@genara-io/sync';
import { fetchSync } from '../../../packages/cli-kit/src/platform';
import { CliError } from '../../../packages/core/src/errors';
import { backendOf, findProjectRoot, requireCredentials, requirePlatformProject, requireProjectState } from '../../../packages/core/src/config';
import { formatWarnings, putWarningsFirst } from '../../../packages/core/src/sync/render';
import type { PluginWarning } from '../../../packages/core/src/plugins/plugin-warnings';
import { runStudioJson } from '../../../packages/cli-kit/src/studio-link';
import { formatPaths } from '../../../packages/cli-kit/src/group-lines';
import { buildRenderError } from '../../../packages/cli-kit/src/render-output';
import { allowFormatCommands, formatHints, readFormatSetup, type FormatCommand } from '../../../packages/core/src/sync/formatter';

export type RunOutcome = { changed: number; written: string[]; deleted: string[]; merged: string[]; conflicts: string[] };

/** What one pull changed, from either backend: the lines below and the JSON of --json are the same for both. */
type Applied = { written: string[]; deleted: string[]; merged: string[]; conflicts: string[] };

// A service class of an app: services/<app>/src/<name>.service.ts or src/<name>/<name>.service.ts, not a client: shop.prisma.service.ts, prisma.service.ts.
const SERVICE_FILE = /^(services\/[^/]+)\/src\/(?!prisma\.service\.ts$)(?:([^/.]+)\/\2|[^/.]+)\.service\.ts$/;

/** Where the work goes on after a pull that wrote service classes for the logic: a line per app. */
export function listNextSteps(written: string[]): string[] {
  const byApp = new Map<string, string[]>();
  for (const path of written) {
    const app = SERVICE_FILE.exec(path)?.[1];
    if (app) byApp.set(app, [...(byApp.get(app) ?? []), path]);
  }
  return [...byApp].map(([app, paths]) => {
    const place = paths.length === 1 ? paths[0]! : `the ${paths.length} files ${app}/src/*/*.service.ts`;
    return `next: write the logic in ${place}${written.includes(`${app}/README.md`) ? `; ${app}/README.md says what is generated and how to build, run and test` : ''}`;
  });
}

/** The lines of a pull: each file once (a merged file is written too, and listed as merged; many share a line per folder), then the count. */
export function printOutcome(result: Applied, hints: string[] = []): RunOutcome {
  for (const line of formatPaths(result.written.filter((written) => !result.merged.includes(written)))) console.log(`  written   ${line}`);
  for (const path of formatPaths(result.deleted)) console.log(`  deleted   ${path}`);
  for (const path of result.merged) console.log(`  merged    ${path} (your edits kept)`);
  // An earlier run's .rej still counts: the clash is open until genara resolve, or a person, removes it.
  for (const path of result.conflicts) console.log(`  conflict  ${path} (see ${path}.rej)`);
  const changed = result.written.length + result.deleted.length;
  console.log(`${changed || 'nothing'} changed${result.conflicts.length ? `, ${result.conflicts.length} conflict(s)` : ''}`);
  if (result.conflicts.length > 0) console.log(CONFLICT_HINT);
  for (const line of [...hints, ...listNextSteps(result.written)]) console.log(line);
  return { changed, written: result.written, deleted: result.deleted, merged: result.merged, conflicts: result.conflicts };
}

/** One sync of a cloud project: the server diffs the spec of the last sync against the current one, the edits land on disk (syncFolder of the engine). */
export async function runOnce(root: string): Promise<RunOutcome> {
  const credentials = requireCredentials();
  const state = requirePlatformProject(root);
  const result = await syncFolder({
    root,
    requestSync: (previousSpec) => fetchSync(credentials, state.platformProjectId, previousSpec, state.serviceIds),
    format: readFormatSetup(root),
  });
  return printOutcome(result, formatHints(result));
}

/** The answer of `genara studio render-project --json`: the render of a local project into its folder. */
type LocalRender = Applied & { ok: boolean; errors: string[]; logs: Record<string, string[]>; hints?: string[]; warnings?: PluginWarning[] };

/**
 * One sync of a local project: local-workspace renders it from the local database into its folder, the same way the
 * platform's render lands (edits kept, clashes left open). What the plugins said comes first, then the files.
 */
export async function runLocalOnce(root: string, render: (projectId: string) => Promise<{ code: number; answer: LocalRender | null }> = (projectId) => runStudioJson<LocalRender>(['render-project', '--project', projectId])): Promise<RunOutcome> {
  const state = requireProjectState(root);
  const { code, answer } = await render(state.projectId);
  if (!answer) throw new CliError('render_failed', `local-workspace could not render the project (exit code ${code})`, 'See the messages above; `genara doctor` checks the installation.');
  const result = putWarningsFirst(answer);
  for (const line of [...formatWarnings(result.warnings), ...Object.entries(result.logs).flatMap(([id, log]) => log.map((line) => `${id}: ${line}`))]) console.log(line);
  // The error names what failed; a render with conflicts still lists its files, and fails after them.
  if (!result.ok && result.conflicts.length === 0) throw buildRenderError(result);
  return printOutcome(result, result.hints ?? []);
}

/** One pull of the folder's project, by its backend: the platform for a cloud project, the local database for a local one. */
export function pullOnce(root: string): Promise<RunOutcome> {
  return backendOf(requireProjectState(root)) === 'local' ? runLocalOnce(root) : runOnce(root);
}

/** The folder of the project this one belongs to, as git finds its repository; the folder itself when none is linked. */
export const findPullRoot = (cwd = process.cwd()): string => findProjectRoot(cwd) ?? cwd;

/** Asks once whether the format commands of .genara/project.json may run here; without `ask` they stay blocked. */
export async function confirmFormatCommands(root: string, ask?: (commands: FormatCommand[]) => Promise<boolean>): Promise<void> {
  const setup = readFormatSetup(root);
  if (setup.allowed || !ask) return;
  if (await ask(setup.declared)) allowFormatCommands(setup.declared);
}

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
