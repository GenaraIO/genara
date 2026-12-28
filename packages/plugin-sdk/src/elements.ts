import type { PluginElementType, PluginReference, ProjectSpecification } from '@genara-io/model';
import type { PluginConfig, PluginContext } from './context.js';
import { mergeConfig } from './manifest-config.js';
import { eventSidesOf } from './graph.js';

type Host = Pick<PluginContext, 'specData' | 'plugins'>;

/** The entry of a plugin in the spec, found by its path or by its registry pin. */
export function referenceOf(ctx: Host, pluginId: string): PluginReference | undefined {
  const artifactId = ctx.plugins.get(pluginId)?.artifactId;
  return (ctx.specData.plugins ?? []).find((entry) => entry.id === pluginId || entry.id === artifactId);
}

/** The ids of one type among the elements an entry of the spec names. */
export const pickElementIds = (reference: Pick<PluginReference, 'appliesTo'> | undefined, type: PluginElementType): string[] =>
  (reference?.appliesTo ?? []).filter((element) => element.type === type).map(({ id }) => id);

/** The elements of one type a plugin applies to, by id; none for a plugin the project does not have. */
export const listElements = (ctx: Host, pluginId: string, type: PluginElementType): string[] => pickElementIds(referenceOf(ctx, pluginId), type);

/** The same from the spec alone, for a plugin known by its path. */
export const listSpecElements = (specData: Pick<ProjectSpecification, 'plugins'>, pluginId: string, type: PluginElementType): string[] =>
  pickElementIds(specData.plugins?.find((entry) => entry.id === pluginId), type);

export const appliesTo = (ctx: Host, pluginId: string, type: PluginElementType, id: string): boolean => listElements(ctx, pluginId, type).includes(id);

type StoredConfig = Partial<PluginConfig> | null | undefined;

/** The settings for one element: the manifest's defaults, the project's on top, then the element's own. */
export function mergeElementConfig(manifest: Parameters<typeof mergeConfig>[0], stored: StoredConfig, own: StoredConfig): PluginConfig {
  const project = mergeConfig(manifest, stored);
  return own ? mergeConfig(manifest, { options: { ...project.options, ...own.options }, rules: { ...project.rules, ...own.rules } }) : project;
}

/** The own settings an entry of the spec keeps for one element. */
export const findElementConfig = (reference: PluginReference | undefined, type: PluginElementType, id: string): StoredConfig =>
  reference?.appliesTo.find((element) => element.type === type && element.id === id)?.configuration as StoredConfig;

/** The settings of a plugin for one element: the manifest's defaults, the project's on top, then the element's own. */
export function readElementConfig(ctx: Host, pluginId: string, type: PluginElementType, id: string): PluginConfig {
  const info = ctx.plugins.get(pluginId);
  if (!info) throw new Error(`${pluginId} is not in the stack, so it has no settings to read`);
  const reference = referenceOf(ctx, pluginId);
  return mergeElementConfig(info.manifest, reference?.configuration as StoredConfig, findElementConfig(reference, type, id));
}

/** A broker of the project and the events, by id, that some services send and receive over it. */
export type ServiceBroker = { pluginId: string; name: string; variables: string[]; published: string[]; consumed: string[] };

/** The plugins that carry events; with `framework` only those that have a client for its apps. */
const listMessagingPlugins = (ctx: Host, framework?: string) =>
  ctx.plugins.all().flatMap(({ id, manifest }) => {
    const { messaging } = manifest.contributes;
    return messaging && (framework === undefined || framework in manifest.extends) ? [{ id, messaging }] : [];
  });

/**
 * The brokers these services need: an event names its broker, a connection makes a service send or receive the event.
 * Sorted by plugin id; a broker none of their events goes over is left out, and one without a client for `framework` too.
 */
export function listServiceBrokers(ctx: Host, serviceIds: string[], framework?: string): ServiceBroker[] {
  const sides = eventSidesOf(ctx.specData);
  const known = new Set(Object.keys(ctx.specData.events ?? {}));
  return listMessagingPlugins(ctx, framework)
    .flatMap(({ id: pluginId, messaging }) => {
      const events = listElements(ctx, pluginId, 'event').filter((id) => known.has(id));
      const pick = (side: 'senders' | 'receivers'): string[] => events.filter((id) => serviceIds.some((serviceId) => sides.get(id)?.[side].has(serviceId)));
      const [published, consumed] = [pick('senders'), pick('receivers')];
      return published.length + consumed.length === 0 ? [] : [{ pluginId, name: messaging.name, variables: messaging.variables ?? [], published, consumed }];
    })
    .sort((left, right) => left.pluginId.localeCompare(right.pluginId));
}

/** The ids of the events a broker carries; with `framework` only over brokers that have a client for its apps. */
export const listServedEvents = (ctx: Host, framework?: string): Set<string> => new Set(listMessagingPlugins(ctx, framework).flatMap(({ id }) => listElements(ctx, id, 'event')));

/** The events these services send or receive that no broker carries, or none with a client for `framework`: they stay in the model and get no code. */
export function listUnservedEvents(ctx: Host, serviceIds: string[], framework?: string): string[] {
  const served = listServedEvents(ctx, framework);
  return [...eventSidesOf(ctx.specData)]
    .filter(([id, { senders, receivers }]) => id in (ctx.specData.events ?? {}) && !served.has(id) && serviceIds.some((serviceId) => senders.has(serviceId) || receivers.has(serviceId)))
    .map(([id]) => id);
}
