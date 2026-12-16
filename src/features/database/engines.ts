import type { DatabaseKind } from "@genara-io/sdk-spec";
import type { Plugin, UpdatePluginRequest } from "@/features/plugin";

export type EngineOffer = {
  id: string;
  kind: DatabaseKind;
  name: string;
  mark: string;
  description: string;
  tags: string[];
  pluginId: string;
  binding: "project" | "database";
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
        binding: entry.binding,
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

const servesDatabase = (plugin: Plugin, databaseId: string, binding: EngineOffer["binding"]) => {
  if (binding === "project") return true;
  const scope = plugin.installation.databaseIds ?? [];
  return scope.length === 0 || scope.includes(databaseId);
};

/** The engine a database runs on: the enabled plugin whose offer covers it; a named choice beats "every database". */
export function findEngine(plugins: Plugin[], database: { id: string; kind: DatabaseKind }): EngineOffer | undefined {
  const matches = plugins
    .filter((plugin) => plugin.installation.enabled)
    .flatMap((plugin) =>
      (plugin.manifest.contributes?.persistence ?? [])
        .filter((entry) => entry.scope === database.kind && servesDatabase(plugin, database.id, entry.binding))
        .map((entry) => ({ plugin, entry })),
    );
  const named = matches.find(({ plugin }) => plugin.installation.databaseIds?.includes(database.id));
  const match = named ?? matches[0];
  if (!match) return undefined;
  return collectOffers([match.plugin]).find(({ offer }) => offer.id === match.entry.id && offer.kind === database.kind)?.offer;
}

/** The plugin change that makes `offer` serve a new database, or null when it already does. */
export function buildEngineBinding(plugin: Plugin, offer: EngineOffer, databaseId: string): UpdatePluginRequest | null {
  const { enabled, databaseIds = [] } = plugin.installation;
  if (offer.binding === "project") return enabled ? null : { enabled: true };
  if (!enabled) return { enabled: true, databaseIds: [databaseId] };
  if (databaseIds.length === 0 || databaseIds.includes(databaseId)) return null;
  return { databaseIds: [...databaseIds, databaseId] };
}
