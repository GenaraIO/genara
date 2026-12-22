import type { DatabaseKind } from '@genara-io/model';
import { getDb } from '../db';
import { readCachedArtifact } from '../plugins/registry';
import { listLocalSources } from '../plugins/sources';

type Offer = { id: string; scope: string; binding: string };
type Installed = { offers: Offer[]; databaseIds: string[] };

const readOffers = (manifest: unknown): Offer[] => {
  const persistence = (manifest as { contributes?: { persistence?: unknown } } | undefined)?.contributes?.persistence;
  return Array.isArray(persistence) ? (persistence as Offer[]) : [];
};

const readIds = (raw: unknown): string[] => (Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : []);

/**
 * The enabled plugins of a project with their persistence offers, read without the network: a local plugin of the same
 * id, else the pinned version in the cache under GENARA_HOME. A plugin found in neither offers nothing here.
 */
export async function readPersistencePlugins(projectId: string): Promise<Installed[]> {
  const rows = await getDb().pluginInstallation.findMany({ where: { project_id: projectId, enabled: true }, orderBy: { created_at: 'asc' } });
  if (rows.length === 0) return [];
  const local = new Map((await listLocalSources()).map((source) => [source.manifest.id, source.manifest]));
  return rows.map((row) => ({
    offers: readOffers(local.get(row.plugin_id) ?? (row.version ? readCachedArtifact(row.plugin_id, row.version)?.manifest : undefined)),
    databaseIds: readIds(row.database_ids),
  }));
}

/**
 * The engine a database runs on, as the frontend's findEngine picks it: the offer of an enabled plugin for its kind that
 * serves it (project-bound: every database; database-bound: the chosen ones, none chosen meaning all); a plugin that
 * names the database beats one that serves every database. Undefined when no plugin offers one.
 */
export function pickEngine(installed: Installed[], database: { id: string; kind: DatabaseKind }): string | undefined {
  const matches = installed.flatMap((plugin) =>
    plugin.offers
      .filter((offer) => offer.scope === database.kind && (offer.binding === 'project' || plugin.databaseIds.length === 0 || plugin.databaseIds.includes(database.id)))
      .map((offer) => ({ offer, named: plugin.databaseIds.includes(database.id) })),
  );
  return (matches.find((match) => match.named) ?? matches[0])?.offer.id;
}
