import type { VersionArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `version`: the version of genara and of each extension */
export async function version(args: VersionArgs): Promise<void> {
  void args;
  process.exitCode = await main(['version', ...globalWords()]);
}
