import type { ProjectSpecification } from '@genara-io/model';

/** A consumer of an event: with a durable it resumes where it stopped; without one it only sees what arrives while it runs. */
export type EventReceiver = { service: string; durable?: string };

/** One event as the workflows draw it, in the shape of libraries/event-contract's EventDefinition. */
export type EventFlow = { subject: string; stream: string; senders: string[]; receivers: EventReceiver[] };

type Element = { type: string } & Record<string, unknown>;

function serviceOf(element: Element | undefined, spec: ProjectSpecification): string | undefined {
  if (element?.type === 'endpoint') return spec.endpoints[element.endpointId as string]?.serviceId;
  if (element?.type === 'process') return spec.processes[element.processId as string]?.serviceId;
  return undefined;
}

/** Default stream of an event: every subject token but the last, upper-cased (user.deleted -> USER, plugin.job.export -> PLUGIN_JOB). */
export const streamOf = (subject: string): string => {
  const tokens = subject.split('.');
  return (tokens.length > 1 ? tokens.slice(0, -1) : tokens).join('_').toUpperCase();
};

/**
 * An arrow from a service's step into an event means it publishes the event; an arrow from the event
 * into a service's step means that service consumes it. Sorted, so a render is stable.
 */
export function eventFlows(spec: ProjectSpecification): EventFlow[] {
  const flows = new Map<string, { senders: Set<string>; receivers: Set<string> }>();
  const nameOf = (serviceId: string) => spec.services[serviceId]?.name ?? serviceId;
  const flowOf = (eventId: string) => {
    const subject = spec.events[eventId]?.name;
    if (!subject) return undefined;
    if (!flows.has(subject)) flows.set(subject, { senders: new Set(), receivers: new Set() });
    return flows.get(subject)!;
  };

  for (const workflow of Object.values(spec.workflows)) {
    const elements = workflow.elements as Record<string, Element>;
    for (const connector of Object.values(workflow.connectors)) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (target?.type === 'event') {
        const sender = serviceOf(origin, spec);
        const flow = flowOf(target.eventId as string);
        if (sender && flow) flow.senders.add(nameOf(sender));
      } else if (origin?.type === 'event') {
        const receiver = serviceOf(target, spec);
        const flow = flowOf(origin.eventId as string);
        if (receiver && flow) flow.receivers.add(nameOf(receiver));
      }
    }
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
