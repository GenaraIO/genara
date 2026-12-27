import { eventSidesOf, type PluginContext, resolveDataType, type ResolvedDataType } from '@genara-io/plugin-sdk';
import { nameEventMethods, sortByCreation } from './event-methods.js';

/** An event an app sends or reads: the topic has its name, `send` is the method that sends it. */
export type AppEvent = { topic: string; send: string; payload?: ResolvedDataType };

export type AppEvents = { published: AppEvent[]; consumed: AppEvent[] };

/**
 * The events of the services of one app, the oldest first: a connection from an endpoint or function of theirs into an
 * event publishes it, one from an event into one of theirs consumes it.
 */
export function listAppEvents(spec: PluginContext['specData'], serviceIds: string[]): AppEvents {
  const sides = eventSidesOf(spec);
  const methods = nameEventMethods(spec);
  const listEvents = (side: 'senders' | 'receivers'): AppEvent[] =>
    sortByCreation(spec.events)
      .filter(([id, { name }]) => name && serviceIds.some((serviceId) => sides.get(id)?.[side].has(serviceId)))
      .map(([id, { name, payloadDataTypeId }]) => ({ topic: name, send: methods.get(id)!, payload: resolveDataType(spec, payloadDataTypeId) }));
  return { published: listEvents('senders'), consumed: listEvents('receivers') };
}

/** The topics of events, each once and sorted, so a render is stable. */
export const listTopics = (events: AppEvent[]): string[] => [...new Set(events.map(({ topic }) => topic))].sort();
