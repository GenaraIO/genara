import { effectiveAccess, type PluginContext } from '@genara-io/plugin-sdk';

type Spec = PluginContext['specData'];

/** What the connections say about who calls whom; everything the monolith wires is read off this. */
export type CallGraph = {
  /** Endpoints an actor or a tool calls: the only ones that get a controller route. */
  external: Set<string>;
  /** Service id → ids of the other services it calls. */
  calls: Map<string, Set<string>>;
  /** Endpoint id → ids of the services that call it. */
  callers: Map<string, Set<string>>;
};

// The calls effectiveAccess derives: one from an endpoint or function of another service is a call between services;
// one from an actor or a tool comes from outside.
export function callGraphOf(spec: Spec): CallGraph {
  const { calls: derived, toolCalls } = effectiveAccess(spec);
  const endpoints = spec.endpoints ?? {};
  const external = new Set<string>();
  const calls = new Map<string, Set<string>>();
  const callers = new Map<string, Set<string>>();

  for (const call of derived) {
    const callee = endpoints[call.endpointId]?.serviceId;
    if (!callee) continue;
    if (call.actorType !== 'SERVICE') {
      external.add(call.endpointId);
      continue;
    }
    if (call.actorRef === callee) continue;
    calls.set(call.actorRef, (calls.get(call.actorRef) ?? new Set()).add(callee));
    callers.set(call.endpointId, (callers.get(call.endpointId) ?? new Set()).add(call.actorRef));
  }
  for (const call of toolCalls) if (call.endpointId && endpoints[call.endpointId]) external.add(call.endpointId);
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
