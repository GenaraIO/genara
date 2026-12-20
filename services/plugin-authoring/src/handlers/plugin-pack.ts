import type { PluginPackArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPluginPack } from '../extension.js';

/**
 * `plugin pack`: build a plugin directory into one archive file
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginPack(args: PluginPackArgs): Promise<void> {
  await runPluginPack(flagsOf(args));
}
