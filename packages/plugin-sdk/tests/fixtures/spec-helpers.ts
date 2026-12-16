import type { AccessLevel, DatabaseEngine, ProjectSpecification } from '@genara-io/model';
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

/**
 * The spec plus one database holding one table (MongoDB: one collection), connected to a service
 * by a workflow arrow from the service's first endpoint (by id).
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
  if (!endpointId) throw new Error(`withDatabase: ${serviceId} has no endpoint to draw the arrow from`);
  const databaseId = `db-${name}`;
  const at = { x: 0, y: 0 };
  return {
    ...specData,
    ...SEEDS[engine](specData, name, databaseId),
    workflows: {
      ...specData.workflows,
      [`w-${name}-${serviceId}`]: {
        name: `Accesses of ${serviceId}`,
        elements: {
          origin: { type: 'endpoint', endpointId, position: at },
          target: { type: 'database', databaseId, position: at },
        },
        connectors: { arrow: { originId: 'origin', destinationId: 'target', access } },
      },
    },
  };
}

/** The spec plus one bucket: an external tool the buckets plugin is installed on, with an arrow from the service's first endpoint. */
export function withBucket(specData: ProjectSpecification, serviceId: string, name: string): ProjectSpecification {
  const endpointId = Object.entries(specData.endpoints)
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id]) => id)
    .sort()[0];
  if (!endpointId) throw new Error(`withBucket: ${serviceId} has no endpoint to draw the arrow from`);
  const toolId = `t-${name}`;
  const at = { x: 0, y: 0 };
  const others = (specData.plugins ?? []).filter((entry) => entry.id !== BUCKETS_PLUGIN);
  const known = (specData.plugins ?? []).find((entry) => entry.id === BUCKETS_PLUGIN);
  const installed = {
    ...(known ?? { id: BUCKETS_PLUGIN, version: '1.0.0', enabled: true, configuration: {}, serviceIds: [] }),
    toolIds: [...new Set([...(known?.toolIds ?? []), toolId])],
  };
  return {
    ...specData,
    externalTools: { ...specData.externalTools, [toolId]: { name } },
    plugins: [...others, installed],
    workflows: {
      ...specData.workflows,
      [`w-${name}-${serviceId}`]: {
        name: `Accesses of ${serviceId}`,
        elements: {
          origin: { type: 'endpoint', endpointId, position: at },
          target: { type: 'externalTool', toolId, position: at },
        },
        connectors: { arrow: { originId: 'origin', destinationId: 'target' } },
      },
    },
  };
}

