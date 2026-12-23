import type { StudioRenderProjectArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runRenderProject } from '../extension.js';

/**
 * `studio render-project`: render a local project into its folder, for genara pull and genara watch
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function studioRenderProject(args: StudioRenderProjectArgs): Promise<void> {
  await runRenderProject(flagsOf(args));
}
