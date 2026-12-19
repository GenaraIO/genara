import type { ExtensionInstallArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/**
 * `extension install`: install extensions
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function extensionInstall(args: ExtensionInstallArgs): Promise<void> {
  process.exitCode = await main(['extension', 'install', ...args.names, ...globalWords()]);
}
