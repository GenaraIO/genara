import type { RenderArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runRender } from '../extension.js';

/**
 * `render`: render a project or a spec file with plugins, offline
 * Your code goes here; the render keeps your edits and changes only what the specification changes.
 */
export async function render(args: RenderArgs): Promise<void> {
  await runRender(flagsOf(args));
}
