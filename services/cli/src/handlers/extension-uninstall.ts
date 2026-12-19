import type { ExtensionUninstallArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/**
 * `extension uninstall`: remove extensions
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function extensionUninstall(args: ExtensionUninstallArgs): Promise<void> {
  process.exitCode = await main(['extension', 'uninstall', ...args.names, ...globalWords()]);
}
