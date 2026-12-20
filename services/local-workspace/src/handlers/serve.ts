import type { ServeArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runServe } from '../extension.js';

/**
 * `serve`: start the web app on localhost
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function serve(args: ServeArgs): Promise<void> {
  await runServe(flagsOf(args));
}
