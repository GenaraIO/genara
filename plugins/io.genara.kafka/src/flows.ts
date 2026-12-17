import type { ProjectSpecification } from '@genara-io/model';

type Element = { type: string } & Record<string, unknown>;

export type ServiceTopics = { published: string[]; consumed: string[] };

function serviceOf(element: Element | undefined, spec: ProjectSpecification): string | undefined {
  if (element?.type === 'endpoint') return spec.endpoints[element.endpointId as string]?.serviceId;
  if (element?.type === 'process') return spec.processes[element.processId as string]?.serviceId;
  return undefined;
}

/**
 * The topics of one service, one per event name: an arrow from its step into an event publishes it,
 * an arrow from an event into its step consumes it. Sorted, so a render is stable.
 */
export function topicsOf(spec: ProjectSpecification, serviceId: string): ServiceTopics {
  const published = new Set<string>();
  const consumed = new Set<string>();

  for (const workflow of Object.values(spec.workflows)) {
    const elements = workflow.elements as Record<string, Element>;
    for (const connector of Object.values(workflow.connectors)) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (target?.type === 'event' && serviceOf(origin, spec) === serviceId) {
        const name = spec.events[target.eventId as string]?.name;
        if (name) published.add(name);
      } else if (origin?.type === 'event' && serviceOf(target, spec) === serviceId) {
        const name = spec.events[origin.eventId as string]?.name;
        if (name) consumed.add(name);
      }
    }
  }

  return { published: [...published].sort(), consumed: [...consumed].sort() };
}
