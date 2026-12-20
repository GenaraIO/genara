import type { RunArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runRun } from '../extension.js';

/**
 * `run`: pull the render of the linked project once
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function run(args: RunArgs): Promise<void> {
  await runRun(flagsOf(args));
}
