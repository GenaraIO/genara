import { resolveKind, type DatabaseKind, type PluginElement, type PluginElementType, type ProjectSpecification } from '@genara-io/model';

/** What the rules read of a manifest; a row of a catalog has the same fields and may lack any of them. */
export type ManifestFacts = {
  id?: string;
  dependencies?: Readonly<Record<string, unknown>>;
  appliesTo?: readonly string[];
  contributes?: { runtime?: unknown; messaging?: unknown; persistence?: readonly { scope: string }[]; databaseLayout?: { kinds: readonly string[] } };
};

/** The elements of a project a plugin gets without being asked. An external tool and a field are always chosen by hand. */
export type ProjectElements = { service: string[]; event: string[]; database: { id: string; kind: DatabaseKind }[]; cronJob: string[] };

export const listProjectElements = (specData: Partial<Pick<ProjectSpecification, 'services' | 'events' | 'databases' | 'cronJobs'>>): ProjectElements => ({
  service: Object.keys(specData.services ?? {}),
  event: Object.keys(specData.events ?? {}),
  database: Object.entries(specData.databases ?? {}).map(([id, database]) => ({ id, kind: resolveKind(database) })),
  cronJob: Object.keys(specData.cronJobs ?? {}),
});

/** The place only one plugin can take: a service has one framework, an event has one broker. */
export function findPlace({ contributes }: ManifestFacts): 'service' | 'event' | undefined {
  if (contributes?.runtime) return 'service';
  return contributes?.messaging ? 'event' : undefined;
}

/** Whether a plugin can store a database of this kind; one that names no kind takes every database. */
export function storesKind({ contributes }: ManifestFacts, kind: string): boolean {
  const kinds = [...(contributes?.databaseLayout?.kinds ?? []), ...(contributes?.persistence ?? []).map((offer) => offer.scope)];
  return kinds.length === 0 || kinds.includes(kind);
}

export const formatElement = ({ type, id }: Pick<PluginElement, 'type' | 'id'>): string => `${type}:${id}`;

/** An installed plugin as the rules see it: its manifest and what it applies to. */
export type InstalledPlugin = { manifest: ManifestFacts; appliesTo: readonly Pick<PluginElement, 'type' | 'id'>[] };

/** The elements another plugin already holds the one place of. */
const collectTaken = (manifest: ManifestFacts, others: readonly InstalledPlugin[]): Set<string> => {
  const place = findPlace(manifest);
  const rivals = place === undefined ? [] : others.filter((other) => findPlace(other.manifest) === place);
  return new Set(rivals.flatMap((rival) => rival.appliesTo.filter((element) => element.type === place).map(formatElement)));
};

/** The installed frameworks a plugin depends on. */
export const listBaseFrameworks = <Plugin extends InstalledPlugin>({ dependencies = {} }: ManifestFacts, others: readonly Plugin[]): Plugin[] =>
  others.filter(({ manifest }) => findPlace(manifest) === 'service' && manifest.id !== undefined && manifest.id in dependencies);

/** The services a plugin can work on: one that depends on a framework of the project needs what that framework writes, so only its services. */
export function pickReach(manifest: ManifestFacts, services: string[], others: readonly InstalledPlugin[]): string[] {
  const bases = listBaseFrameworks(manifest, others);
  if (bases.length === 0) return services;
  const rendered = new Set(bases.flatMap(({ appliesTo }) => appliesTo.filter(({ type }) => type === 'service').map(({ id }) => id)));
  return services.filter((id) => rendered.has(id));
}

/** What a new plugin applies to when nobody says: every element of its types that is free for it and in its reach. */
export function listDefaultElements(manifest: ManifestFacts, elements: ProjectElements, others: readonly InstalledPlugin[] = []): PluginElement[] {
  const taken = collectTaken(manifest, others);
  const ids: Partial<Record<string, string[]>> = { ...elements, service: pickReach(manifest, elements.service, others), database: elements.database.filter(({ kind }) => storesKind(manifest, kind)).map(({ id }) => id) };
  return (manifest.appliesTo ?? []).flatMap((type) => (ids[type] ?? []).map((id) => ({ type: type as PluginElementType, id }))).filter((element) => !taken.has(formatElement(element)));
}

/** The first two plugins that would share the one place of an element. */
export function findRival(manifest: ManifestFacts, appliesTo: InstalledPlugin['appliesTo'], others: readonly InstalledPlugin[]): Pick<PluginElement, 'type' | 'id'> | undefined {
  const taken = collectTaken(manifest, others);
  return appliesTo.find((element) => taken.has(formatElement(element)));
}

/**
 * Whether an installed plugin gets a new element: when it has all others of the type (of a database: of its kind). The first one of
 * a type goes to every plugin of that type, unless several would compete for its one place. `others` already hold the element where they
 * take it: a plugin that depends on a framework follows it, so the frameworks are asked first.
 */
export function takesNewElement(plugin: InstalledPlugin, element: { type: keyof ProjectElements; id: string; kind?: DatabaseKind }, elements: ProjectElements, others: readonly InstalledPlugin[]): boolean {
  const { manifest, appliesTo } = plugin;
  if (!(manifest.appliesTo ?? []).includes(element.type)) return false;
  if (element.type === 'database' && !storesKind(manifest, element.kind!)) return false;
  const siblings = element.type === 'database' ? elements.database.filter(({ kind }) => kind === element.kind).map(({ id }) => id) : element.type === 'service' ? pickReach(manifest, elements.service, others) : elements[element.type];
  if (!siblings.includes(element.id)) return false;
  const rest = siblings.filter((id) => id !== element.id);
  const own = new Set(appliesTo.filter(({ type }) => type === element.type).map(({ id }) => id));
  if (rest.length > 0) return rest.every((id) => own.has(id));
  return findPlace(manifest) !== element.type || !others.some((other) => findPlace(other.manifest) === element.type);
}

type NewElement = Parameters<typeof takesNewElement>[1];

/**
 * The installed plugins that get a new element; `elements` already holds it. A framework chosen for a new service stands for the
 * frameworks, null for none. The rest is asked after them, because a plugin that depends on a framework follows its services.
 */
export function pickJoiningPlugins<Plugin extends InstalledPlugin>(installed: readonly Plugin[], element: NewElement, elements: ProjectElements, chosen?: Plugin | null): Plugin[] {
  const pickFrom = (candidates: readonly Plugin[], joined: readonly Plugin[]): Plugin[] =>
    candidates.filter((plugin) => {
      const others = installed.filter((other) => other !== plugin).map((other) => (joined.includes(other) ? { ...other, appliesTo: [...other.appliesTo, element] } : other));
      return takesNewElement(plugin, element, elements, others);
    });
  const isFramework = ({ manifest }: Plugin): boolean => findPlace(manifest) === 'service';
  const frameworks = chosen === undefined ? pickFrom(installed.filter(isFramework), []) : chosen === null ? [] : [chosen];
  return [...frameworks, ...pickFrom(installed.filter((plugin) => !isFramework(plugin)), frameworks)];
}

/** Whether a plugin is an engine: it takes databases and nothing else, while an ORM also takes the services that read them. */
export const isEngine = ({ appliesTo = [], contributes }: ManifestFacts): boolean => (contributes?.persistence ?? []).length > 0 && appliesTo.every((type) => type === 'database');

/** The installed plugin that says which engine a database runs on. An engine beats an ORM, which only names the one it was written for. */
export function pickEnginePlugin<Plugin extends InstalledPlugin>(installed: readonly Plugin[], database: { id: string; kind: string }): Plugin | undefined {
  const serving = installed.filter(({ manifest, appliesTo }) => (manifest.contributes?.persistence ?? []).some(({ scope }) => scope === database.kind) && appliesTo.some(({ type, id }) => type === 'database' && id === database.id));
  return serving.find(({ manifest }) => isEngine(manifest)) ?? serving[0];
}
