import { effectiveAccess, type PluginContext } from '@genara-io/plugin-sdk';

type Spec = PluginContext['specData'];

/** What the connections say about who calls the endpoints of a workload. */
export type CallGraph = {
  /** Endpoints that need a route: an actor, a tool or a service outside the workload calls them. */
  routed: Set<string>;
  /** Pairs of an endpoint and one it calls in another service of the workload: a direct call. */
  direct: [string, string][];
  /** Calls between a service inside and one outside, as the id of the caller and the id of the endpoint. */
  leaving: [string, string][];
};

/** Reads the calls of a workload off the connections; `memberIds` are its services. */
export function readCalls(spec: Spec, memberIds: Set<string>): CallGraph {
  const { calls, toolCalls } = effectiveAccess(spec);
  const ownerOf = (endpointId: string): string | undefined => spec.endpoints?.[endpointId]?.serviceId;
  const isMember = (endpointId: string): boolean => memberIds.has(ownerOf(endpointId) ?? '');

  const routed = new Set<string>();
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

  const direct: [string, string][] = [];
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    if (from.type !== 'endpoint' || to.type !== 'endpoint') continue;
    if (isMember(from.id) && isMember(to.id) && ownerOf(from.id) !== ownerOf(to.id)) direct.push([from.id, to.id]);
  }
  return { routed, direct, leaving: [...leaving.keys()].sort().map((key) => leaving.get(key)!) };
}

/** True if `to` leads back to `from`: Nest then needs forwardRef at the constructor. */
export function closesCycle(calls: Map<string, Set<string>>, from: string, to: string): boolean {
  const seen = new Set<string>();
  const pending = [to];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (current === from) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    pending.push(...(calls.get(current) ?? []));
  }
  return false;
}
