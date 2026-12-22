import { SPEC_SNAPSHOT_PATH, type ChangeOp } from '@genara-io/engine';
import { fetchSync } from '../../../packages/cli-kit/src/platform';
import { CliError } from '../../../packages/core/src/errors';
import { requireCredentials, requirePlatformProject } from '../../../packages/core/src/config';
import { DiskStore } from '../../../packages/core/src/sync/disk-store';
import { formatChangeSet, formatHints, writeRenderCopies } from '../../../packages/core/src/sync/format-sync';
import { allowFormatCommands, readFormatSetup, type FormatCommand } from '../../../packages/core/src/sync/formatter';
import { readSpecSnapshot, writeSpecSnapshot } from '../../../packages/core/src/sync/spec-snapshot';
import { applyDiff, CONFLICT_HINT, openConflicts, rejects } from '../../../packages/core/src/sync/sync';

export type RunOutcome = { changed: number; written: string[]; deleted: string[]; merged: string[]; conflicts: string[] };

const touchesSnapshot = (op: ChangeOp): boolean =>
  op.op === 'rename' ? op.from === SPEC_SNAPSHOT_PATH || op.to === SPEC_SNAPSHOT_PATH : op.path === SPEC_SNAPSHOT_PATH;

/** One sync: the server diffs the spec of the last sync against the current one, the edits land on disk. */
export async function runOnce(root: string): Promise<RunOutcome> {
  const credentials = requireCredentials();
  const state = requirePlatformProject(root);
  const store = new DiskStore(root);
  const setup = readFormatSetup(root);

  const result = await fetchSync(credentials, state.platformProjectId, readSpecSnapshot(store), state.serviceIds);
  const previous = new Map(Object.entries(result.previous ?? {}));
  const formatted = await formatChangeSet(root, store, { ops: result.changeSet.ops.filter((op) => !touchesSnapshot(op)) }, undefined, setup, previous);
  const changeSet = formatted.changeSet;
  const applied = applyDiff(store, changeSet);
  writeRenderCopies(store, formatted.copies);

  // Conflicts go next to the file as `.rej`, like `git apply --reject`: the base moves on below.
  for (const [path, text] of rejects(changeSet, applied.conflicts)) store.write(`${path}.rej`, text);
  // Written from the response, not the op: a server-normalized spec would make that edit conflict and pin the base.
  writeSpecSnapshot(store, result.spec);

  // A merged file is written too; it is listed once, as merged.
  for (const path of applied.changed.filter((changed) => !applied.drifted.includes(changed))) console.log(`  written   ${path}`);
  for (const path of applied.deleted) console.log(`  deleted   ${path}`);
  for (const path of applied.drifted) console.log(`  merged    ${path} (your edits kept)`);
  // An earlier run's .rej still counts: the clash is open until the file is merged and the .rej deleted.
  const conflicts = openConflicts(store, applied.conflicts.map((conflict) => conflict.path));
  for (const path of conflicts) console.log(`  conflict  ${path} (see ${path}.rej)`);

  const changed = applied.changed.length + applied.deleted.length;
  console.log(`${changed || 'nothing'} changed${conflicts.length ? `, ${conflicts.length} conflict(s)` : ''}`);
  if (conflicts.length > 0) console.log(CONFLICT_HINT);
  for (const line of formatHints(formatted)) console.log(line);
  return { changed, written: applied.changed, deleted: applied.deleted, merged: applied.drifted, conflicts };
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
