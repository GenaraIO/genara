import type { PluginDevArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPluginDev } from '../extension.js';

/**
 * `plugin dev`: live preview of a declarative plugin
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginDev(args: PluginDevArgs): Promise<void> {
  await runPluginDev(flagsOf(args));
}
