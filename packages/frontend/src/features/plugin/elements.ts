import { findPlace, formatElement, listBaseFrameworks, listDefaultElements, pickJoiningPlugins, pickReach, type ProjectElements } from "@genara-io/plugin-sdk/element-rules";
import type { DatabaseKind, PluginElementType } from "@genara-io/model";
import { collectDependencies } from "./dependents";
import type { Plugin, PluginElement, PluginIconUrls, PluginInstallation, PluginManifest, UpdatePluginRequest } from "./types";

/** The types a plugin is put on by ticking elements in a list; a field gets its plugin in the data type. */
export const LISTED_TYPES = ["service", "event", "database", "cronJob", "externalTool"] as const;
export type ListedType = (typeof LISTED_TYPES)[number];

export type ElementRef = { type: PluginElementType; id: string };
export type NewElement = { type: keyof ProjectElements; id: string; kind?: DatabaseKind };

/** An element of the project as the lists show it; `detail` is the quiet text at the end of its row. */
export type ListedElement = { id: string; name: string; kind?: DatabaseKind; detail?: string };
export type ListedElements = Record<ListedType, ListedElement[]>;

/** The pictures of a manifest, for the views that keep only a few of its fields. */
export const pickIcons = ({ iconUrl, iconDarkUrl }: PluginIconUrls): PluginIconUrls => ({ iconUrl, iconDarkUrl });

export const appliesToType = (manifest: PluginManifest, type: PluginElementType): boolean => (manifest.appliesTo ?? []).includes(type);

/** The ids of one type a plugin works on. */
export const listElementIds = (installation: Pick<PluginInstallation, "appliesTo">, type: PluginElementType): string[] =>
  installation.appliesTo.filter((element) => element.type === type).map(({ id }) => id);

/** The installed plugins as the shared rules read them. */
export const listInstalled = (plugins: readonly Plugin[]) =>
  plugins.filter((plugin) => plugin.installation.enabled).map((plugin) => ({ plugin, manifest: plugin.manifest, appliesTo: plugin.installation.appliesTo }));

const toProjectElements = (elements: ListedElements): ProjectElements => ({
  service: elements.service.map(({ id }) => id),
  event: elements.event.map(({ id }) => id),
  database: elements.database.map(({ id, kind }) => ({ id, kind: kind ?? "relational" })),
  cronJob: elements.cronJob.map(({ id }) => id),
});

/** What a plugin gets when it is installed without a choice; the backend applies the same rule. */
export const listDefaults = (plugin: Plugin, elements: ListedElements, plugins: readonly Plugin[]): PluginElement[] =>
  listDefaultElements(plugin.manifest, toProjectElements(elements), listInstalled(plugins.filter((other) => other !== plugin))) as PluginElement[];

/** The elements another plugin holds the one place of, each with the name of that plugin: a service has one framework, an event one broker. */
export function listTakenElements(manifest: PluginManifest, plugins: readonly Plugin[]): Map<string, string> {
  const place = findPlace(manifest);
  if (place === undefined) return new Map();
  const rivals = listInstalled(plugins).filter((other) => other.manifest.id !== manifest.id && findPlace(other.manifest) === place);
  return new Map(rivals.flatMap(({ plugin, appliesTo }) => appliesTo.filter(({ type }) => type === place).map((element) => [formatElement(element), readPluginName(plugin.manifest)] as const)));
}

/** The services a plugin cannot work on, each with the framework it needs there. */
export function listUnreachable(manifest: PluginManifest, services: readonly ListedElement[], plugins: readonly Plugin[]): Map<string, string> {
  const installed = listInstalled(plugins);
  const ids = services.map(({ id }) => id);
  const reach = new Set(pickReach(manifest, ids, installed));
  const needed = listBaseFrameworks(manifest, installed).map(({ plugin }) => readPluginName(plugin.manifest)).join(", ");
  return new Map(ids.filter((id) => !reach.has(id)).map((id) => [formatElement({ type: "service", id }), needed]));
}

export const readPluginName = (manifest: PluginManifest): string => manifest.displayName ?? manifest.id;

/** A plugin as the cards for one element show it. */
export type ElementPlugin = {
  id: string;
  name: string;
  description: string;
  icons?: PluginIconUrls;
  // The plugins it cannot run beside.
  conflictsWith: string[];
  // Takes the one place of the element: of these cards only one can be ticked.
  exclusive: boolean;
  // The elements of the asked type it works on.
  elementIds: string[];
};

const isConflict = (left: PluginManifest, right: PluginManifest): boolean => (left.conflictsWith ?? []).includes(right.id) || (right.conflictsWith ?? []).includes(left.id);

/** Whether the project can take a plugin with everything it brings along; the backend refuses one that conflicts with an installed plugin. */
function isInstallable({ manifest, installation }: Plugin, plugins: readonly Plugin[]): boolean {
  if (installation.enabled) return true;
  const byId = new Map(plugins.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  const installed = plugins.filter((plugin) => plugin.installation.enabled).map((plugin) => plugin.manifest);
  return [manifest.id, ...collectDependencies(byId, manifest.id)].every((id) => {
    const brought = byId.get(id);
    return installed.some((other) => other.id === id) || (brought !== undefined && !installed.some((other) => isConflict(brought, other)));
  });
}

/** The plugins of the catalog a type of element can take, the ones the project already has first. */
export const listElementPlugins = (plugins: readonly Plugin[], type: PluginElementType): ElementPlugin[] =>
  plugins
    .filter((plugin) => appliesToType(plugin.manifest, type) && isInstallable(plugin, plugins))
    .sort((a, b) => Number(b.installation.enabled) - Number(a.installation.enabled))
    .map((plugin) => ({
      id: plugin.manifest.id,
      name: readPluginName(plugin.manifest),
      description: plugin.manifest.description,
      icons: pickIcons(plugin.manifest),
      conflictsWith: plugins.filter((other) => isConflict(plugin.manifest, other.manifest)).map((other) => other.manifest.id),
      exclusive: findPlace(plugin.manifest) === type,
      elementIds: listElementIds(plugin.installation, type),
    }));

export const covers = (plugin: ElementPlugin, elementId: string): boolean => plugin.elementIds.includes(elementId);

/** Which plugins work on an element. */
export const listSelection = (plugins: readonly ElementPlugin[], elementId: string): string[] => plugins.filter((plugin) => covers(plugin, elementId)).map(({ id }) => id);

/** Ticks or unticks a card; a new one takes the place of an element from the plugin that had it, and unticks what it cannot run beside. */
export function togglePlugin(plugins: readonly ElementPlugin[], selected: readonly string[], pluginId: string): string[] {
  if (selected.includes(pluginId)) return selected.filter((id) => id !== pluginId);
  const ticked = plugins.find(({ id }) => id === pluginId);
  const isLost = (plugin: ElementPlugin) => (ticked?.exclusive && plugin.exclusive) || ticked?.conflictsWith.includes(plugin.id);
  return plugins.filter((plugin) => plugin.id === pluginId || (selected.includes(plugin.id) && !isLost(plugin))).map(({ id }) => id);
}

/** Which plugins a new element gets by itself, the framework chosen for a new service in place of the usual one. */
export function listJoiningPlugins(plugins: readonly Plugin[], element: NewElement, elements: ListedElements, frameworkId?: string): string[] {
  const installed = listInstalled(plugins);
  const all = toProjectElements({ ...elements, [element.type]: [...elements[element.type], element] });
  const chosen = frameworkId === undefined ? undefined : (installed.find(({ manifest }) => manifest.id === frameworkId) ?? null);
  return pickJoiningPlugins(installed, element, all, chosen).map(({ manifest }) => manifest.id);
}

export type ElementUpdate = { pluginId: string; data: UpdatePluginRequest };

/**
 * The changes that leave exactly the selected plugins on an element. First the ones that let go of it, because two plugins never share
 * its one place, then the one that takes that place, then the rest.
 */
export function planElementUpdates(plugins: readonly Plugin[], element: ElementRef, selected: readonly string[]): ElementUpdate[] {
  const key = formatElement(element);
  const changes = plugins.flatMap((plugin) => {
    const { manifest, installation } = plugin;
    const has = installation.enabled && installation.appliesTo.some((entry) => formatElement(entry) === key);
    const wanted = selected.includes(manifest.id);
    if (!appliesToType(manifest, element.type) || has === wanted) return [];
    const own = installation.enabled ? installation.appliesTo : [];
    const appliesTo = wanted ? [...own, { type: element.type, id: element.id } as PluginElement] : own.filter((entry) => formatElement(entry) !== key);
    const order = !wanted ? 0 : findPlace(manifest) === element.type ? 1 : 2;
    return [{ order, update: { pluginId: manifest.id, data: { ...(installation.enabled ? {} : { enabled: true }), appliesTo } } }];
  });
  return changes.sort((a, b) => a.order - b.order).map(({ update }) => update);
}
