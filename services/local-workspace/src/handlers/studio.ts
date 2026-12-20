import type { StudioArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runStudio } from '../extension.js';

/**
 * `studio`: open Genara Studio, the web app, in the browser
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function studio(args: StudioArgs): Promise<void> {
  await runStudio(flagsOf(args));
}
