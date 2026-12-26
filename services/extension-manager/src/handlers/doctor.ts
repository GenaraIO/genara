import type { DoctorArgs } from '../types.js';
import { globalWords } from '../../../../packages/cli-kit/src/commander';
import { main } from '../dispatch.js';

/** `doctor`: what the commands need: node, bun, the extensions, the login */
export async function doctor(args: DoctorArgs): Promise<void> {
  void args;
  process.exitCode = await main(['doctor', ...globalWords()]);
}
