import type { StatusArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `status`: who is signed in and the project of this folder (also: whoami) */
export async function status(args: StatusArgs): Promise<void> {
  void args;
  process.exitCode = await main(['status', ...globalWords()]);
}
