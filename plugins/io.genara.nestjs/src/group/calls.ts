import type { PluginContext } from '@genara-io/plugin-sdk';

type Spec = PluginContext['specData'];

/** What the workflows say about who calls whom; everything the monolith wires is read off this. */
export type CallGraph = {
  /** Endpoints an actor calls: the only ones that get a controller route. */
  external: Set<string>;
  /** Service id → ids of the other services it calls. */
  calls: Map<string, Set<string>>;
  /** Endpoint id → ids of the services that call it. */
  callers: Map<string, Set<string>>;
};

// An arrow from a service, or its endpoint or process, into an endpoint or a whole other service is a call,
// the same rule effectiveAccess uses. Only an actor counts as outside.
export function callGraphOf(spec: Pick<Spec, 'endpoints' | 'processes' | 'workflows'>): CallGraph {
  const endpoints = spec.endpoints ?? {};
  const processes = spec.processes ?? {};
  const external = new Set<string>();
  const calls = new Map<string, Set<string>>();
  const callers = new Map<string, Set<string>>();

  const endpointsOfService = (serviceId: string): string[] =>
    Object.entries(endpoints).filter(([, endpoint]) => endpoint.serviceId === serviceId).map(([id]) => id);

  for (const workflow of Object.values(spec.workflows ?? {})) {
    const elements = workflow.elements ?? {};
    for (const connector of Object.values(workflow.connectors ?? {})) {
      const origin = elements[connector.originId];
      const target = elements[connector.destinationId];
      if (!origin || (target?.type !== 'endpoint' && target?.type !== 'service')) continue;
      // An arrow into a whole service reaches every endpoint of it.
      const reached = target.type === 'endpoint' ? (endpoints[target.endpointId] ? [target.endpointId] : []) : endpointsOfService(target.serviceId);
      const callee = target.type === 'endpoint' ? endpoints[target.endpointId]?.serviceId : target.serviceId;
      if (!callee) continue;

      if (origin.type === 'actor') {
        for (const endpointId of reached) external.add(endpointId);
        continue;
      }
      const from =
        origin.type === 'service' ? origin.serviceId
          : origin.type === 'endpoint' ? endpoints[origin.endpointId]?.serviceId
            : origin.type === 'process' ? processes[origin.processId]?.serviceId
              : undefined;
      if (!from || from === callee) continue;
      calls.set(from, (calls.get(from) ?? new Set()).add(callee));
      for (const endpointId of reached) callers.set(endpointId, (callers.get(endpointId) ?? new Set()).add(from));
    }
  }
  return { external, calls, callers };
}

/** True if `to` leads back to `from`: Nest then needs forwardRef on that import. */
export function closesCycle(graph: CallGraph, from: string, to: string): boolean {
  const seen = new Set<string>();
  const pending = [to];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    pending.push(...(graph.calls.get(current) ?? []));
  }
  return false;
}
