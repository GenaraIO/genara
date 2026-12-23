import type { WatchArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runWatch } from '../extension.js';

/**
 * `watch`: pull again on every change of the linked project
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function watch(args: WatchArgs): Promise<void> {
  await runWatch(flagsOf(args));
}
