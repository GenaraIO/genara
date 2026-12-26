import type { InitArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runInit } from '../extension.js';

/** `init`: create a local project for a folder */
export async function init(args: InitArgs): Promise<void> {
  await runInit(flagsOf(args));
}
