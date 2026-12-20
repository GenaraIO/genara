import type { ServeRenderProjectArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runRenderProject } from '../extension.js';

/**
 * `serve render-project`: render a local project into its folder, for genara render --project
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function serveRenderProject(args: ServeRenderProjectArgs): Promise<void> {
  await runRenderProject(flagsOf(args));
}
