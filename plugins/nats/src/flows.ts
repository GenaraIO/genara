import { eventSidesOf, type PluginContext } from '@genara-io/plugin-sdk';

type ProjectSpecification = PluginContext['specData'];

/** A consumer of an event: with a durable it resumes where it stopped; without one it only sees what arrives while it runs. */
export type EventReceiver = { service: string; durable?: string };

/** One event as the connections draw it, in the shape of libraries/event-contract's EventDefinition. */
export type EventFlow = { subject: string; stream: string; senders: string[]; receivers: EventReceiver[] };

/** Default stream of an event: every subject token but the last, upper-cased (user.deleted -> USER, plugin.job.export -> PLUGIN_JOB). */
export const streamOf = (subject: string): string => {
  const tokens = subject.split('.');
  return (tokens.length > 1 ? tokens.slice(0, -1) : tokens).join('_').toUpperCase();
};

/**
 * A connection from a service's endpoint or function into an event means it publishes the event; one from the event into
 * a service's endpoint or function means that service consumes it. Events of one subject are one flow. Sorted, so a
 * render is stable.
 */
export function eventFlows(spec: ProjectSpecification): EventFlow[] {
  const flows = new Map<string, { senders: Set<string>; receivers: Set<string> }>();
  const nameOf = (serviceId: string) => spec.services?.[serviceId]?.name ?? serviceId;
  for (const [eventId, sides] of eventSidesOf(spec)) {
    const subject = spec.events?.[eventId]?.name;
    if (!subject) continue;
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
      // A sender reading its own event back (editors on its other replicas) needs no durable: it only wants what is new.
      receivers: [...receivers].sort().map((service) => (senders.has(service) ? { service } : { service, durable: service })),
    }))
    .sort((a, b) => a.subject.localeCompare(b.subject));
}
