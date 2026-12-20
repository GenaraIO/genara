import type { LoginArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runLogin } from '../extension.js';

/**
 * `login`: sign in to the Genara platform
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function login(args: LoginArgs): Promise<void> {
  await runLogin(flagsOf(args));
}
