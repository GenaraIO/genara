import { eventSidesOf, type PluginContext } from '@genara-io/plugin-sdk';

export type ServiceTopics = { published: string[]; consumed: string[] };

/**
 * The topics of one service, one per event name: a connection from its endpoint or function into an event publishes it,
 * one from an event into its endpoint or function consumes it. Sorted, so a render is stable.
 */
export function topicsOf(spec: PluginContext['specData'], serviceId: string): ServiceTopics {
  const published = new Set<string>();
  const consumed = new Set<string>();
  for (const [eventId, { senders, receivers }] of eventSidesOf(spec)) {
    const name = spec.events?.[eventId]?.name;
    if (!name) continue;
    if (senders.has(serviceId)) published.add(name);
    if (receivers.has(serviceId)) consumed.add(name);
  }
  return { published: [...published].sort(), consumed: [...consumed].sort() };
}
