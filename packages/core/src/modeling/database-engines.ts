import type { DatabaseKind } from '@genara-io/model';
import { pickEnginePlugin, type InstalledPlugin } from '@genara-io/plugin-sdk';
import { readInstalledPlugins } from './plugin-elements';

type Offer = { id: string; scope: string };

/** The installed plugins of a project, as the pick of an engine reads them. */
export const readPersistencePlugins = async (projectId: string): Promise<InstalledPlugin[]> => (await readInstalledPlugins(projectId)).map(({ plugin }) => plugin);

/** The engine a database runs on: the offer for its kind of the plugin that names it. Undefined when no plugin does. */
export function pickEngine(installed: InstalledPlugin[], database: { id: string; kind: DatabaseKind }): string | undefined {
  const offers = (pickEnginePlugin(installed, database)?.manifest.contributes?.persistence ?? []) as readonly Offer[];
  return offers.find((offer) => offer.scope === database.kind)?.id;
}
