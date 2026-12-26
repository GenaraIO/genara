import type { ExtensionInstallArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `extension install`: install extensions */
export async function extensionInstall(args: ExtensionInstallArgs): Promise<void> {
  process.exitCode = await main(['extension', 'install', ...args.names, ...globalWords()]);
}
