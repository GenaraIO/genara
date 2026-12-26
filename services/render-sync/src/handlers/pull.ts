import type { PullArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPull } from '../extension.js';

/** `pull`: render the linked project into this folder once, keeping your edits */
export async function pull(args: PullArgs): Promise<void> {
  await runPull(flagsOf(args));
}
