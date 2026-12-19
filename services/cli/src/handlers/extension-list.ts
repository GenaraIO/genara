import type { ExtensionListArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/**
 * `extension list`: the installed extensions, their packages and where they were found
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function extensionList(args: ExtensionListArgs): Promise<void> {
  process.exitCode = await main(['extension', 'list', ...(args.all ? ['--all'] : []), ...globalWords()]);
}
