import type { LoginArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runLogin } from '../extension.js';

/** `login`: sign in to the Genara platform */
export async function login(args: LoginArgs): Promise<void> {
  await runLogin(flagsOf(args));
}
