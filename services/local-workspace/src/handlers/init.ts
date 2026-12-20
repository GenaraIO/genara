import type { InitArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runInit } from '../extension.js';

/**
 * `init`: create a local project for a folder
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function init(args: InitArgs): Promise<void> {
  await runInit(flagsOf(args));
}
