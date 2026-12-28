import type { PluginContext } from '@genara-io/plugin-sdk';

type Spec = PluginContext['specData'];
type End = { type: string; id: string };

/** The elements of a kind, the oldest first: where a name repeats, the newcomer takes the number and no other one is renamed. */
export function sortByCreation<T extends { createdAt?: Date | string }>(elements: Record<string, T> | undefined): [string, T][] {
  const readTime = ({ createdAt }: T): number => (createdAt === undefined ? 0 : new Date(createdAt).getTime());
  return Object.entries(elements ?? {}).sort(([leftId, left], [rightId, right]) => readTime(left) - readTime(right) || (leftId < rightId ? -1 : 1));
}

/** True if `to` leads back to `from`. */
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

// The kinds with a method in the app; an event has one that sends it and one that receives it.
const METHODS = new Set(['endpoint', 'function', 'event']);

const compareTargets = (left: End, right: End): number => Number(left.type === 'event') - Number(right.type === 'event') || (`${left.type}:${left.id}` < `${right.type}:${right.id}` ? -1 : 1);

/**
 * What the connections lead from each endpoint, function and event to, by key: events last, the rest by id. An id never
 * changes, so a rename or another connection moves no line. What leads to itself is left out: that call would never end.
 */
export function listTargets(spec: Spec): Map<string, string[]> {
  const ends = new Map<string, Map<string, End>>();
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    if (!METHODS.has(from.type) || !METHODS.has(to.type) || (from.type === to.type && from.id === to.id)) continue;
    const key = `${from.type}:${from.id}`;
    ends.set(key, (ends.get(key) ?? new Map<string, End>()).set(`${to.type}:${to.id}`, to));
  }
  return new Map([...ends].map(([key, targets]) => [key, [...targets.values()].sort(compareTargets).map(({ type, id }) => `${type}:${id}`)]));
}

/** A connection that would close a circle, as the keys of its caller and its callee. */
export type ClosingCall = [caller: string, callee: string];

/**
 * The targets without the calls that close a circle: those would go round without an end. The oldest connections stay, so
 * a new one takes no line away. An event counts only where a broker carries it.
 */
export function breakCircles(spec: Spec, targets: Map<string, string[]>, carried: ReadonlySet<string>): { targets: Map<string, string[]>; closing: ClosingCall[] } {
  const kept = new Map<string, Set<string>>();
  const closing: ClosingCall[] = [];
  for (const [, { from, to }] of sortByCreation(spec.connections)) {
    const [caller, callee] = [`${from.type}:${from.id}`, `${to.type}:${to.id}`];
    if (!targets.get(caller)?.includes(callee) || [from, to].some(({ type, id }) => type === 'event' && !carried.has(id))) continue;
    if (closesCycle(kept, caller, callee)) closing.push([caller, callee]);
    else kept.set(caller, (kept.get(caller) ?? new Set<string>()).add(callee));
  }
  return { targets: new Map([...targets].map(([caller, callees]) => [caller, callees.filter((callee) => kept.get(caller)?.has(callee))])), closing };
}
