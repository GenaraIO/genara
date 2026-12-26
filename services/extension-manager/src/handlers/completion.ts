import type { CompletionArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `completion`: a completion script for the shell */
export async function completion(args: CompletionArgs): Promise<void> {
  process.exitCode = await main(['completion', args.shell, ...globalWords()]);
}
