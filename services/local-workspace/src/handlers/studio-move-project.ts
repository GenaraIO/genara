import type { StudioMoveProjectArgs } from '../types.js';
import { flagsOf } from '../../../../packages/cli-kit/src/commander';
import { runMoveProject } from '../extension.js';

/** `studio move-project`: move a local project to the platform, for genara link */
export async function studioMoveProject(args: StudioMoveProjectArgs): Promise<void> {
  await runMoveProject(flagsOf(args));
}
