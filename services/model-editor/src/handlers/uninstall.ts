import type { UninstallArgs } from '../types.js';
import { uninstallPlugins } from '../install.js';

/** `uninstall`: remove plugins from the project */
export async function uninstall(args: UninstallArgs): Promise<void> {
  await uninstallPlugins(args.plugin, args.projectId);
}
