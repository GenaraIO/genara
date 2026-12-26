import type { PluginDevArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPluginDev } from '../extension.js';

/** `plugin dev`: render a specification with the plugins in development, again on every change */
export async function pluginDev(args: PluginDevArgs): Promise<void> {
  await runPluginDev(flagsOf(args));
}
