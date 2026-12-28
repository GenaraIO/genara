import { buildAppUnits, eventSidesOf, listElements, type PluginContext, resolveDataType, type ResolvedDataType } from '@genara-io/plugin-sdk';
import type { AppStream } from './app.js';
import { nameEventMethods, sortByCreation } from './event-methods.js';
import type { StreamSettings } from './streams.js';

/** An app that reads an event: its copies share a durable, which goes on where it stopped. */
export type EventReceiver = { service: string; durable: string };

/** One event as the connections draw it, in the shape of libraries/event-contract's EventDefinition. */
export type EventFlow = { subject: string; stream: string; senders: string[]; receivers: EventReceiver[] };

/** An event an app sends or reads: `name` as the model has it, `send` is the method that sends it. */
export type AppEvent = { name: string; subject: string; stream: string; send: string; payload?: ResolvedDataType };

export type AppEvents = { published: AppEvent[]; consumed: AppEvent[] };

// What a subject cannot hold: white space and the two wildcards.
const NOT_IN_SUBJECT = /[\s*>]+/g;
// What the name of an account, a consumer or a stream cannot hold here: anything but ASCII letters, digits, "_" and "-".
const NOT_IN_NAME = /[^A-Za-z0-9_-]+/g;
// A lower-case letter or digit followed by a capital marks where the next word starts.
const CAMEL_BREAK = /([a-z0-9])([A-Z])/g;

/** The subject of an event: its name, where NATS allows that. */
export const nameSubject = (event: string): string =>
  event.trim().replace(NOT_IN_SUBJECT, '-').split('.').filter((token) => token !== '').join('.');

/** What NATS knows an app by: its account, its durables and its inbox. */
export const nameApp = (name: string): string => name.replace(NOT_IN_NAME, '-');

/** Default stream of an event: every subject token but the last, upper-cased (user.deleted -> USER, plugin.job.export -> PLUGIN_JOB, OrderPlaced -> ORDER_PLACED). */
export const streamOf = (subject: string): string => {
  const tokens = subject.split('.');
  return (tokens.length > 1 ? tokens.slice(0, -1) : tokens).join('_').replace(CAMEL_BREAK, '$1_$2').replace(NOT_IN_NAME, '_').toUpperCase();
};

/**
 * Only the events that go over NATS. A connection from a service's endpoint or function into an event means its app publishes the event; one from
 * the event into a service's endpoint or function means that app consumes it. Events of one subject are one flow. Sorted, so a
 * render is stable.
 */
export function eventFlows(ctx: PluginContext): EventFlow[] {
  const spec = ctx.specData;
  const chosen = new Set(listElements(ctx, 'genara/nats', 'event'));
  const flows = new Map<string, { senders: Set<string>; receivers: Set<string> }>();
  // Services that share an app share its identity.
  const apps = new Map(buildAppUnits(ctx).flatMap(({ name, serviceIds }) => serviceIds.map((id) => [id, name] as const)));
  const nameOf = (serviceId: string) => nameApp(apps.get(serviceId) ?? serviceId);
  for (const [eventId, sides] of eventSidesOf(spec)) {
    const subject = nameSubject(spec.events?.[eventId]?.name ?? '');
    if (!subject || !chosen.has(eventId)) continue;
    const flow = flows.get(subject) ?? { senders: new Set<string>(), receivers: new Set<string>() };
    for (const sender of sides.senders) flow.senders.add(nameOf(sender));
    for (const receiver of sides.receivers) flow.receivers.add(nameOf(receiver));
    flows.set(subject, flow);
  }

  return [...flows.entries()]
    .map(([subject, { senders, receivers }]) => ({
      subject,
      stream: streamOf(subject),
      senders: [...senders].sort(),
      receivers: [...receivers].sort().map((service) => ({ service, durable: service })),
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
}

/** The events of the services of one app that go over NATS, the oldest first. */
export function listAppEvents(ctx: Pick<PluginContext, 'specData' | 'plugins'>, serviceIds: string[], flows: EventFlow[]): AppEvents {
  const spec = ctx.specData;
  const chosen = new Set(listElements(ctx, 'genara/nats', 'event'));
  const streams = new Map(flows.map(({ subject, stream }) => [subject, stream]));
  const sides = eventSidesOf(spec);
  const methods = nameEventMethods(spec);
  const listEvents = (side: 'senders' | 'receivers'): AppEvent[] =>
    sortByCreation(spec.events).flatMap(([id, { name, payloadDataTypeId }]) => {
      const subject = nameSubject(name);
      const stream = streams.get(subject);
      if (stream === undefined || !chosen.has(id) || !serviceIds.some((serviceId) => sides.get(id)?.[side].has(serviceId))) return [];
      return [{ name, subject, stream, send: methods.get(id)!, payload: resolveDataType(spec, payloadDataTypeId) }];
    });
  return { published: listEvents('senders'), consumed: listEvents('receivers') };
}

/** The streams the events of an app lie in. */
export function listAppStreams({ published, consumed }: AppEvents, flows: EventFlow[], settings: StreamSettings): AppStream[] {
  return [...new Set([...published, ...consumed].map(({ stream }) => stream))].sort().map((name) => ({
    name,
    subjects: flows.filter(({ stream }) => stream === name).map(({ subject }) => subject),
    isWorkQueue: settings.workqueue.has(name),
  }));
}

/** Events by their name, each once and sorted, so a render is stable. */
export const listByName = (events: AppEvent[]): AppEvent[] => [...new Map(events.map((event) => [event.name, event])).values()].sort((left, right) => (left.name < right.name ? -1 : 1));
