import type { DatabaseKind } from "@genara-io/model";
import { isEngine, pickEnginePlugin } from "@genara-io/plugin-sdk/element-rules";
import { listElementIds, listInstalled, planElementUpdates, type ElementUpdate, type Plugin } from "@/features/plugin";

export type EngineOffer = {
  id: string;
  kind: DatabaseKind;
  name: string;
  mark: string;
  description: string;
  tags: string[];
  pluginId: string;
  // Names of enabled plugins this engine's plugin cannot run beside; empty when it can be chosen.
  blockedBy: string[];
};

export type UpcomingEngine = { id: string; kind: DatabaseKind; name: string; mark: string };

// Shown as "coming soon" in the wizard, even when a catalog plugin already offers the engine.
export const UPCOMING_ENGINES: UpcomingEngine[] = [
  { id: "mysql", kind: "relational", name: "MySQL", mark: "My" },
  { id: "mariadb", kind: "relational", name: "MariaDB", mark: "Ma" },
  { id: "sqlite", kind: "relational", name: "SQLite", mark: "Sq" },
];

export const isUpcoming = (offer: { id: string; kind: DatabaseKind }) =>
  UPCOMING_ENGINES.some((engine) => engine.id === offer.id && engine.kind === offer.kind);

const KIND_ORDER: DatabaseKind[] = ["relational", "collection", "keyvalue", "vector"];

const isDatabaseKind = (scope: string): scope is DatabaseKind => (KIND_ORDER as string[]).includes(scope);

const pluginName = (plugin: Plugin) => plugin.manifest.displayName ?? plugin.manifest.id;

function findBlockers(plugin: Plugin, plugins: Plugin[]): string[] {
  const own = plugin.manifest.conflictsWith ?? [];
  return plugins
    .filter((other) => other.manifest.id !== plugin.manifest.id && other.installation.enabled)
    .filter((other) => own.includes(other.manifest.id) || (other.manifest.conflictsWith ?? []).includes(plugin.manifest.id))
    .map(pluginName);
}

const countMetDependencies = (plugin: Plugin, enabled: Set<string>) =>
  Object.keys(plugin.manifest.dependencies ?? {}).filter((id) => enabled.has(id)).length;

function collectOffers(plugins: Plugin[]): { offer: EngineOffer; score: number }[] {
  const enabled = new Set(plugins.filter((plugin) => plugin.installation.enabled).map((plugin) => plugin.manifest.id));
  return plugins.flatMap((plugin) => {
    const blockedBy = findBlockers(plugin, plugins);
    const score = (plugin.installation.enabled ? 100 : 0) + countMetDependencies(plugin, enabled);
    return (plugin.manifest.contributes?.persistence ?? []).flatMap((entry) => {
      if (!isDatabaseKind(entry.scope)) return [];
      const offer: EngineOffer = {
        id: entry.id,
        kind: entry.scope,
        name: entry.name,
        mark: entry.mark,
        description: entry.description,
        tags: entry.tags ?? [],
        pluginId: plugin.manifest.id,
        blockedBy,
      };
      return [{ offer, score }];
    });
  });
}

const isBetter = (candidate: { offer: EngineOffer; score: number }, current: { offer: EngineOffer; score: number }) => {
  const free = candidate.offer.blockedBy.length === 0;
  const currentFree = current.offer.blockedBy.length === 0;
  if (free !== currentFree) return free;
  return candidate.score > current.score;
};

/** One offer per engine and kind: several plugins may offer PostgreSQL, the one that fits the project wins. */
export function collectEngines(plugins: Plugin[]): EngineOffer[] {
  const best = new Map<string, { offer: EngineOffer; score: number }>();
  for (const candidate of collectOffers(plugins)) {
    const key = `${candidate.offer.kind}:${candidate.offer.id}`;
    const current = best.get(key);
    if (!current || isBetter(candidate, current)) best.set(key, candidate);
  }
  return [...best.values()]
    .map((entry) => entry.offer)
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name));
}

/** The engine a database runs on, picked by the same rule as in the backend. */
export function findEngine(plugins: Plugin[], database: { id: string; kind: DatabaseKind }): EngineOffer | undefined {
  const plugin = pickEnginePlugin(listInstalled(plugins), database)?.plugin;
  return plugin && collectOffers([plugin]).find(({ offer }) => offer.kind === database.kind)?.offer;
}

/** The changes that make a new database run on `offer`: its plugin takes it, and another engine that took it by itself lets go. */
export function planEngineUpdates(plugins: Plugin[], offer: EngineOffer, databaseId: string): ElementUpdate[] {
  const serving = plugins.filter((plugin) => plugin.installation.enabled && listElementIds(plugin.installation, "database").includes(databaseId));
  const isOtherEngine = ({ manifest }: Plugin) => isEngine(manifest) && !(manifest.contributes?.persistence ?? []).some((entry) => entry.scope === offer.kind && entry.id === offer.id);
  const kept = serving.filter((plugin) => !isOtherEngine(plugin)).map((plugin) => plugin.manifest.id);
  return planElementUpdates(plugins, { type: "database", id: databaseId }, [...kept, offer.pluginId]);
}
