import { connectionIdOf, type AccessLevel, type ElementRef, type ProjectSpecification } from '@genara-io/model';

/** Refs for hand-built specs: the ends of a connection. */
export const ep = (id: string): ElementRef => ({ type: 'endpoint', id });
export const fn = (id: string): ElementRef => ({ type: 'function', id });
export const ev = (id: string): ElementRef => ({ type: 'event', id });
export const actor = (id: string): ElementRef => ({ type: 'actor', id });
export const tool = (id: string, endpointKey?: string): ElementRef => ({ type: 'externalTool', id, ...(endpointKey ? { endpointKey } : {}) });
export const db = (id: string): ElementRef => ({ type: 'database', id });
export const cron = (id: string): ElementRef => ({ type: 'cronJob', id });

/** One connection of a hand-built spec: its two ends and, into a database, the level. */
export type Pair = [ElementRef, ElementRef, AccessLevel?];

/** The connections of a hand-built spec, keyed by their derived ids. */
export function connectionsOf(...pairs: Pair[]): ProjectSpecification['connections'] {
  return Object.fromEntries(pairs.map(([from, to, access]) => [connectionIdOf(from, to), { from, to, ...(access ? { access } : {}) }]));
}

/** The spec with these connections added. */
export function connect<S extends Pick<ProjectSpecification, 'connections'>>(spec: S, ...pairs: Pair[]): S {
  return { ...spec, connections: { ...spec.connections, ...connectionsOf(...pairs) } };
}

/** Actors for hand-built specs: World, any signed-in caller, and the roles admin and customer. */
export const ACTORS: NonNullable<ProjectSpecification['actors']> = {
  world: { name: 'World', identity: { kind: 'public' } },
  signed: { name: 'Signed in', identity: { kind: 'authenticated' } },
  admin: { name: 'Admin', identity: { kind: 'role', role: 'admin' } },
  customer: { name: 'Customer', identity: { kind: 'role', role: 'customer' } },
};

/** The workloads of a hand-built spec from groups of services, keyed `wl-<name>`. */
export function workloadsOf(groups: { name: string; serviceIds: string[] }[]): NonNullable<ProjectSpecification['workloads']> {
  return Object.fromEntries(groups.map((group) => [`wl-${group.name}`, { name: group.name, serviceIds: [...group.serviceIds] }]));
}
