import { CONFLICT_HINT, syncFolder } from '@genara-io/engine/sync';
import { fetchSync } from '../../../packages/cli-kit/src/platform';
import { CliError } from '../../../packages/core/src/errors';
import { requireCredentials, requirePlatformProject } from '../../../packages/core/src/config';
import { allowFormatCommands, formatHints, readFormatSetup, type FormatCommand } from '../../../packages/core/src/sync/formatter';

export type RunOutcome = { changed: number; written: string[]; deleted: string[]; merged: string[]; conflicts: string[] };

/** One sync: the server diffs the spec of the last sync against the current one, the edits land on disk (syncFolder of the engine). */
export async function runOnce(root: string): Promise<RunOutcome> {
  const credentials = requireCredentials();
  const state = requirePlatformProject(root);
  const result = await syncFolder({
    root,
    requestSync: (previousSpec) => fetchSync(credentials, state.platformProjectId, previousSpec, state.serviceIds),
    format: readFormatSetup(root),
  });

  // A merged file is written too; it is listed once, as merged.
  for (const path of result.written.filter((written) => !result.merged.includes(written))) console.log(`  written   ${path}`);
  for (const path of result.deleted) console.log(`  deleted   ${path}`);
  for (const path of result.merged) console.log(`  merged    ${path} (your edits kept)`);
  // An earlier run's .rej still counts: the clash is open until the file is merged and the .rej deleted.
  for (const path of result.conflicts) console.log(`  conflict  ${path} (see ${path}.rej)`);

  const changed = result.written.length + result.deleted.length;
  console.log(`${changed || 'nothing'} changed${result.conflicts.length ? `, ${result.conflicts.length} conflict(s)` : ''}`);
  if (result.conflicts.length > 0) console.log(CONFLICT_HINT);
  for (const line of formatHints(result)) console.log(line);
  return { changed, written: result.written, deleted: result.deleted, merged: result.merged, conflicts: result.conflicts };
}

/** Asks once whether the format commands of .genara/project.json may run here; without `ask` they stay blocked. */
export async function confirmFormatCommands(root: string, ask?: (commands: FormatCommand[]) => Promise<boolean>): Promise<void> {
  const setup = readFormatSetup(root);
  if (setup.allowed || !ask) return;
  if (await ask(setup.declared)) allowFormatCommands(setup.declared);
}

/** Conflicts stay as `.rej` files; the run then ends with the conflict exit code. */
export function assertNoConflicts(outcome: RunOutcome): void {
  if (outcome.conflicts.length === 0) return;
  throw new CliError('conflict', `${outcome.conflicts.length} file(s) conflict; see the .rej files next to them`, 'Merge each .rej by hand, delete it, then run again.');
}

export async function runCommand(root: string): Promise<RunOutcome> {
  const outcome = await runOnce(root);
  assertNoConflicts(outcome);
  return outcome;
}
