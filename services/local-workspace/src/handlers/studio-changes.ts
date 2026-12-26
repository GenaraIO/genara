import type { StudioChangesArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runChanges } from '../extension.js';

/** `studio changes`: the change stream of a local project, for genara watch */
export async function studioChanges(args: StudioChangesArgs): Promise<void> {
  await runChanges(flagsOf(args));
}
