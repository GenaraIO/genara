import type { PluginPublishArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPublish } from '../extension.js';

/**
 * `plugin publish`: publish a plugin to the Genara catalog
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginPublish(args: PluginPublishArgs): Promise<void> {
  await runPublish(flagsOf(args));
}
