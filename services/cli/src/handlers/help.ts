import type { HelpArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/**
 * `help`: help for genara, a command or a group of commands
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function help(args: HelpArgs): Promise<void> {
  process.exitCode = await main(['help', ...(args.topic ?? []), ...globalWords()]);
}
