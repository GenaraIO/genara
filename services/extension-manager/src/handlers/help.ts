import type { HelpArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `help`: help for genara, a command or a group of commands */
export async function help(args: HelpArgs): Promise<void> {
  process.exitCode = await main(['help', ...(args.topic ?? []), ...globalWords()]);
}
