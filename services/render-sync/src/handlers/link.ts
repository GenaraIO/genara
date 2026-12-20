import type { LinkArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runLinkCommand } from '../extension.js';

/**
 * `link`: choose the platform project this folder renders
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function link(args: LinkArgs): Promise<void> {
  await runLinkCommand(flagsOf(args));
}
