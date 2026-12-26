import type { StudioArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runStudio } from '../extension.js';

/** `studio`: open Genara Studio, the web app, in the browser */
export async function studio(args: StudioArgs): Promise<void> {
  await runStudio(flagsOf(args));
}
