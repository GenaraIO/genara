import { connectionIdOf, type AccessLevel, type DatabaseEngine, type ElementRef, type PluginElementType, type PluginReference, type ProjectSpecification } from '@genara-io/model';
import { BUCKETS_PLUGIN } from '../../src/databases.js';

// Copy of the spec helpers in @genara-io/plugin-testing: that package depends on the SDK, so the SDK's tests cannot import it.
type DatabaseSeed = (specData: ProjectSpecification, name: string, databaseId: string) => Partial<ProjectSpecification>;

const SEEDS: Record<DatabaseEngine, DatabaseSeed> = {
  postgresql: (specData, name, databaseId) => ({
    databases: { ...specData.databases, [databaseId]: { name } },
    tables: {
      ...specData.tables,
      [`t-${name}`]: { databaseId, name: 'record', columns: [{ id: `c-${name}-id`, name: 'id', type: 'uuid', primaryKey: true }], foreignKeys: [] },
    },
  }),
  mongodb: (specData, name, databaseId) => ({
    databases: { ...specData.databases, [databaseId]: { name, engine: 'mongodb', validation: 'strict' } },
    collections: {
      ...specData.collections,
      [`c-${name}`]: { databaseId, name: 'records', timestamps: true, fields: [{ name: 'title', type: 'string' }], indexes: [] },
    },
  }),
};

/** One connection from → to, drawn on a flow of its own so it explains itself. */
function drawn(
  specData: ProjectSpecification,
  serviceId: string,
  name: string,
  from: ElementRef,
  to: ElementRef,
  access?: AccessLevel,
): Pick<ProjectSpecification, 'connections' | 'flows'> {
  const connectionId = connectionIdOf(from, to);
  const at = { x: 0, y: 0 };
  return {
    connections: { ...specData.connections, [connectionId]: { from, to, ...(access === 'read' ? { access } : {}) } },
    flows: {
      ...specData.flows,
      [`f-${name}-${serviceId}`]: {
        name: `Accesses of ${serviceId}`,
        nodes: { origin: { ref: from, position: at }, target: { ref: to, position: at } },
        edges: { arrow: { connectionId, fromNode: 'origin', toNode: 'target' } },
      },
    },
  };
}

/**
 * The spec plus one database holding one table (MongoDB: one collection), connected to a service
 * by a connection from the service's first endpoint (by id).
 */
export function withDatabase(
  specData: ProjectSpecification,
  serviceId: string,
  name: string,
  access: AccessLevel = 'readwrite',
  engine: DatabaseEngine = 'postgresql',
): ProjectSpecification {
  const endpointId = Object.entries(specData.endpoints)
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id]) => id)
    .sort()[0];
  if (!endpointId) throw new Error(`withDatabase: ${serviceId} has no endpoint to connect from`);
  const databaseId = `db-${name}`;
  return {
    ...specData,
    ...SEEDS[engine](specData, name, databaseId),
    ...drawn(specData, serviceId, name, { type: 'endpoint', id: endpointId }, { type: 'database', id: databaseId }, access),
  };
}

/** The entry of a plugin in a spec, with the ids it applies to per type. */
export const install = (id: string, ids: Partial<Record<PluginElementType, string[]>> = {}, extra: Partial<PluginReference> = {}): PluginReference => ({
  id,
  version: '1.0.0',
  configuration: {},
  appliesTo: Object.entries(ids).flatMap(([type, list]) => list.map((elementId) => ({ type: type as PluginElementType, id: elementId }))),
  ...extra,
});

/** The spec plus one bucket: an external tool the buckets plugin applies to, with a connection from the service's first endpoint. */
export function withBucket(specData: ProjectSpecification, serviceId: string, name: string): ProjectSpecification {
  const endpointId = Object.entries(specData.endpoints)
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id]) => id)
    .sort()[0];
  if (!endpointId) throw new Error(`withBucket: ${serviceId} has no endpoint to connect from`);
  const toolId = `t-${name}`;
  const others = (specData.plugins ?? []).filter((entry) => entry.id !== BUCKETS_PLUGIN);
  const known = (specData.plugins ?? []).find((entry) => entry.id === BUCKETS_PLUGIN);
  const installed = known ?? install(BUCKETS_PLUGIN);
  return {
    ...specData,
    externalTools: { ...specData.externalTools, [toolId]: { name } },
    plugins: [...others, { ...installed, appliesTo: [...installed.appliesTo, { type: 'externalTool', id: toolId }] }],
    ...drawn(specData, serviceId, name, { type: 'endpoint', id: endpointId }, { type: 'externalTool', id: toolId }),
  };
}


/** Refs for hand-built specs. */
export const ep = (id: string): ElementRef => ({ type: 'endpoint', id });
export const fn = (id: string): ElementRef => ({ type: 'function', id });
export const ev = (id: string): ElementRef => ({ type: 'event', id });
export const actor = (id: string): ElementRef => ({ type: 'actor', id });
export const tool = (id: string, endpointKey?: string): ElementRef => ({ type: 'externalTool', id, ...(endpointKey ? { endpointKey } : {}) });
export const db = (id: string): ElementRef => ({ type: 'database', id });
export const cron = (id: string): ElementRef => ({ type: 'cronJob', id });

/** The connections of a hand-built spec, keyed by their derived ids. */
export function connectionsOf(...pairs: [ElementRef, ElementRef, AccessLevel?][]): ProjectSpecification['connections'] {
  return Object.fromEntries(pairs.map(([from, to, access]) => [connectionIdOf(from, to), { from, to, ...(access ? { access } : {}) }]));
}

/** The three kinds of actor a spec has: World, any signed-in caller, and roles by name. */
export const ACTORS: NonNullable<ProjectSpecification['actors']> = {
  world: { name: 'World', identity: { kind: 'public' } },
  signed: { name: 'Signed in', identity: { kind: 'authenticated' } },
  admin: { name: 'Admin', identity: { kind: 'role', role: 'admin' } },
  sales: { name: 'Sales', identity: { kind: 'role', role: 'sales' } },
};
