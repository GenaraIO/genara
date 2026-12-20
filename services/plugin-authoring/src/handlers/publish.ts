import type { PublishArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPublish } from '../extension.js';

/**
 * `publish`: publish the plugins of a catalog folder
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function publish(args: PublishArgs): Promise<void> {
  await runPublish(flagsOf(args));
}
