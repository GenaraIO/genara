import { eventSidesOf, listElements, type PluginContext, resolveDataType, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { nameEventMethods, sortByCreation } from './event-methods.js';

/** An event an app sends or reads: the topic has its name, `send` is the method that sends it. */
export type AppEvent = { topic: string; send: string; payload?: ResolvedDataType };

export type AppEvents = { published: AppEvent[]; consumed: AppEvent[] };

/**
 * The events of the services of one app that go over Kafka, the oldest first: a connection from an endpoint or function of theirs into an
 * event publishes it, one from an event into one of theirs consumes it.
 */
export function listAppEvents(ctx: Pick<PluginContext, 'specData' | 'plugins'>, serviceIds: string[]): AppEvents {
  const spec = ctx.specData;
  const chosen = new Set(listElements(ctx, 'genara/kafka', 'event'));
  const sides = eventSidesOf(spec);
  const methods = nameEventMethods(spec);
  const listEvents = (side: 'senders' | 'receivers'): AppEvent[] =>
    sortByCreation(spec.events)
      .filter(([id, { name }]) => name && chosen.has(id) && serviceIds.some((serviceId) => sides.get(id)?.[side].has(serviceId)))
      .map(([id, { name, payloadDataTypeId }]) => ({ topic: name, send: methods.get(id)!, payload: resolveDataType(spec, payloadDataTypeId) }));
  return { published: listEvents('senders'), consumed: listEvents('receivers') };
}

/** The topics of events, each once and sorted, so a render is stable. */
export const listTopics = (events: AppEvent[]): string[] => [...new Set(events.map(({ topic }) => topic))].sort();
