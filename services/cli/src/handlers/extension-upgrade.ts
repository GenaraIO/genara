import type { ExtensionUpgradeArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/**
 * `extension upgrade`: move extensions to their latest version
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function extensionUpgrade(args: ExtensionUpgradeArgs): Promise<void> {
  process.exitCode = await main(['extension', 'upgrade', ...(args.names ?? []), ...globalWords()]);
}
