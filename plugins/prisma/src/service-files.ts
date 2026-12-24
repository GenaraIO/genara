import { HELPERS, type PluginContext } from '@genara-io/plugin-sdk';
import { inUnit, type Unit } from './units.js';

// A service in the folder of its name, such as src/venues/venues.service.ts.
const IN_FOLDER = /^src\/([^/]+)\/\1\.service\.ts$/;

/** The service classes genara/nestjs wrote for one service: the one of the group folder, src/<service>.service.ts, or one per resource. */
export async function listServiceFiles(ctx: PluginContext, unit: Unit, serviceName: string): Promise<string[]> {
  const folder = HELPERS.kebab(serviceName);
  const single = inUnit(unit, unit.grouped ? `src/${folder}/${folder}.service.ts` : `src/${folder}.service.ts`);
  if (unit.grouped || (await ctx.workspace.exists(single))) return [single];
  return (await ctx.workspace.list(inUnit(unit, 'src'))).filter((path) => IN_FOLDER.test(path.slice(inUnit(unit, '').length))).sort();
}
