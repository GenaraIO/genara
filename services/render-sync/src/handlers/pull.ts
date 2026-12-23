import type { PullArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPull } from '../extension.js';

/**
 * `pull`: render the linked project into this folder once, keeping your edits
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pull(args: PullArgs): Promise<void> {
  await runPull(flagsOf(args));
}
