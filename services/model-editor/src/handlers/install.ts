import type { InstallArgs } from '../types.js';
import { installPlugins } from '../install.js';

/** `install`: install plugins in the project, or change the version, elements or options of installed ones */
export async function install(args: InstallArgs): Promise<void> {
  const { projectId: project, serviceIds: services, databaseIds: databases, eventIds: events, ...options } = args;
  await installPlugins(args.plugin, { ...options, project, services, databases, events });
}
