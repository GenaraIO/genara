import { effectiveAccess, type PluginContext } from '@genara-io/plugin-sdk';

type Spec = PluginContext['specData'];

/** What the connections say about who calls the endpoints of a workload. */
export type CallGraph = {
  /** Endpoints that need a route: an actor, a tool or a service outside the workload calls them, or nobody yet. */
  routed: Set<string>;
  /** Calls between a service inside and one outside, as the id of the caller and the id of the endpoint. */
  leaving: [string, string][];
};

/** Reads the calls of a workload off the connections; `memberIds` are its services. */
export function readCalls(spec: Spec, memberIds: Set<string>): CallGraph {
  const { calls, toolCalls } = effectiveAccess(spec);
  const ownerOf = (endpointId: string): string | undefined => spec.endpoints?.[endpointId]?.serviceId;
  const isMember = (endpointId: string): boolean => memberIds.has(ownerOf(endpointId) ?? '');

  const called = new Set(Object.values(spec.connections ?? {}).flatMap(({ to }) => (to.type === 'endpoint' ? [to.id] : [])));
  const routed = new Set(Object.keys(spec.endpoints ?? {}).filter((id) => isMember(id) && !called.has(id)));
  const leaving = new Map<string, [string, string]>();
  for (const call of calls) {
    if (ownerOf(call.endpointId) === undefined) continue;
    const isInside = isMember(call.endpointId);
    if (call.actorType !== 'SERVICE') {
      if (isInside) routed.add(call.endpointId);
      continue;
    }
    if (memberIds.has(call.actorRef) === isInside) continue;
    leaving.set(`${call.actorRef} ${call.endpointId}`, [call.actorRef, call.endpointId]);
    if (isInside) routed.add(call.endpointId);
  }
  for (const call of toolCalls) if (call.endpointId && isMember(call.endpointId)) routed.add(call.endpointId);

  return { routed, leaving: [...leaving.keys()].sort().map((key) => leaving.get(key)!) };
}
