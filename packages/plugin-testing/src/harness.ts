import {
  connectionIdOf,
  type AccessLevel,
  type DatabaseEngine,
  type ElementRef,
  type ProjectSpecification,
  type ProjectSpecificationAPI,
} from '@genara-io/model';
import { BUCKETS_PLUGIN } from '@genara-io/plugin-sdk';
import { install, installAll, type TestSpec } from './install.js';
import { generateStack, MemoryStore, treeFingerprint, type ApplyStackInput, type GenerateResult } from '@genara-io/engine';

export { assertManifestInSync } from '@genara-io/plugin-sdk/manifest-file';

/**
 * The two mandatory tests every plugin must pass before it is published, plus the pieces they
 * are built from. This harness runs plugin modules in-process — the sandboxing hosts add process
 * isolation, not different semantics: both go through the same `generateStack`.
 */

export type StackInput = Omit<ApplyStackInput, 'spec' | 'specData'> & {
  spec?: ProjectSpecificationAPI;
  /** A plugin of the stack without an entry in `plugins`, or with one without `appliesTo`, applies to every element of its types (installAll). */
  specData?: TestSpec;
};

/** Kernel tests exercise ordering and files, not spec traversal — a stub keeps them dependency-free. */
export const stubSpec = (): ProjectSpecificationAPI =>
  ({} as unknown as ProjectSpecificationAPI);

const withSpec = (input: StackInput): ApplyStackInput => ({
  ...input,
  spec: input.spec ?? stubSpec(),
  specData: installAll(input.specData ?? {}, input.plugins, input.services.map(({ id }) => id)) as ProjectSpecification,
});

export async function runStack(store: MemoryStore, input: StackInput): Promise<GenerateResult> {
  return generateStack(store, withSpec(input));
}

export function diffSnapshots(
  left: Record<string, string>,
  right: Record<string, string>,
): string[] {
  const differences: string[] = [];
  for (const path of new Set([...Object.keys(left), ...Object.keys(right)])) {
    if (!(path in left)) differences.push(`${path}: only in second run`);
    else if (!(path in right)) differences.push(`${path}: only in first run`);
    else if (left[path] !== right[path]) differences.push(`${path}: content differs`);
  }
  return differences.sort();
}

const expectClean = (result: GenerateResult, label: string): void => {
  if (result.errors.length > 0) {
    throw new Error(`${label} failed:\n${result.errors.map((error) => `  ${error}`).join('\n')}`);
  }
};

/** Same stack, two fresh runs, byte-identical trees — the determinism badge in test form. */
export async function assertDeterministic(input: StackInput): Promise<void> {
  const first = new MemoryStore();
  const second = new MemoryStore();
  expectClean(await runStack(first, input), 'assertDeterministic: first run');
  expectClean(await runStack(second, input), 'assertDeterministic: second run');

  if (treeFingerprint(first) !== treeFingerprint(second)) {
    const differences = diffSnapshots(first.snapshot(), second.snapshot());
    throw new Error(`Two runs of the same stack differ:\n${differences.join('\n')}`);
  }
}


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
  const tools = installed.appliesTo.filter((element) => element.id !== toolId);
  return {
    ...specData,
    externalTools: { ...specData.externalTools, [toolId]: { name } },
    plugins: [...others, { ...installed, appliesTo: [...tools, { type: 'externalTool', id: toolId }] }],
    ...drawn(specData, serviceId, name, { type: 'endpoint', id: endpointId }, { type: 'externalTool', id: toolId }),
  };
}

