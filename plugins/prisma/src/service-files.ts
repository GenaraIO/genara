import { type AppUnit, HELPERS, inUnit, type PluginContext } from '@genara-io/plugin-sdk';

// A service in the folder of its name, such as venues/venues.service.ts below the folder it is searched in.
const IN_FOLDER = /^([^/]+)\/\1\.service\.ts$/;

/** The service classes genara/nestjs wrote for one service, one per resource; in a workload they stand below the folder of the service. */
export async function listServiceFiles(ctx: PluginContext, unit: AppUnit, serviceName: string): Promise<string[]> {
  const folder = HELPERS.kebab(serviceName);
  // genara/nestjs adds -service to a folder whose name one of its own has, such as health.
  const roots = unit.grouped ? [`src/${folder}/`, `src/${folder}-service/`] : ['src/'];
  const all = await ctx.workspace.list(inUnit(unit, 'src'));
  for (const root of roots) {
    const files = all.filter((path) => path.startsWith(inUnit(unit, root)) && IN_FOLDER.test(path.slice(inUnit(unit, root).length))).sort();
    if (files.length > 0) return files;
  }
  return [];
}

/** The way from the folder of a file up to src, such as `..` for src/venues/venues.service.ts. */
export const buildWayUp = (unit: AppUnit, path: string): string =>
  path.slice(inUnit(unit, 'src/').length).split('/').slice(1).map(() => '..').join('/');
