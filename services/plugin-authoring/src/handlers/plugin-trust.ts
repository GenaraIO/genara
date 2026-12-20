import type { PluginTrustArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runPluginTrust } from '../extension.js';

/**
 * `plugin trust`: review a plugin archive and trust it
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function pluginTrust(args: PluginTrustArgs): Promise<void> {
  await runPluginTrust(flagsOf(args));
}
