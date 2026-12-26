import type { LsArgs } from '../types.js';
import { listInstalled } from '../install.js';

/** `ls`: list the plugins installed in the project, with version and scope */
export async function ls(args: LsArgs): Promise<void> {
  await listInstalled(args.projectId);
}
