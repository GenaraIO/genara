import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { findUnreachedDatabases } from '../../src/spec/model-warnings';

const table = (databaseId: string) => ({ databaseId, name: 't', columns: [], foreignKeys: [] });
const spec = (extra: Record<string, unknown> = {}) =>
  ({
    services: { 'svc-app': { name: 'app' } },
    endpoints: { 'ep-list': { serviceId: 'svc-app' } },
    processes: {},
    databases: { 'db-library': { name: 'library' }, 'db-docs': { name: 'docs', kind: 'collection' } },
    tables: { t1: table('db-library'), t2: table('db-library'), t3: table('db-library') },
    collections: { c1: { databaseId: 'db-docs' } },
    workflows: {},
    ...extra,
  }) as unknown as ProjectSpecification;

const arrow = (databaseId: string) => ({
  w1: {
    name: 'Accesses of app',
    elements: { e: { type: 'endpoint', endpointId: 'ep-list' }, d: { type: 'database', databaseId } },
    connectors: { k: { originId: 'e', destinationId: 'd' } },
  },
});

describe('findUnreachedDatabases', () => {
  it('names each database no service reaches, what it holds, and both ways to connect it (benchmark: empty schema.prisma)', () => {
    expect(findUnreachedDatabases(spec()).map((warning) => warning.message)).toEqual([
      'database docs (1 collection) is connected to no service, so no service gets a client or models for it. Connect it with a workflow arrow from an endpoint or process of app to the database (genara studio); on the platform: genara model databases link docs --service-id app --access readwrite',
      'database library (3 tables) is connected to no service, so no service gets a client or models for it. Connect it with a workflow arrow from an endpoint or process of app to the database (genara studio); on the platform: genara model databases link library --service-id app --access readwrite',
    ]);
  });

  it('says nothing about a database a workflow arrow connects to a service', () => {
    expect(findUnreachedDatabases(spec({ workflows: arrow('db-library') })).map((warning) => warning.message.split(' (')[0])).toEqual(['database docs']);
  });

  it('leaves the service open when there are several or none, and the content out when the database is empty', () => {
    const several = findUnreachedDatabases(spec({ services: { a: { name: 'orders' }, b: { name: 'billing' } }, databases: { e: { name: 'empty' } }, workflows: undefined }));
    expect(several).toEqual([
      {
        message:
          'database empty is connected to no service, so no service gets a client or models for it. Connect it with a workflow arrow from an endpoint or process of <service> to the database (genara studio); on the platform: genara model databases link empty --service-id <service> --access readwrite',
      },
    ]);
    expect(findUnreachedDatabases(spec({ services: undefined, databases: undefined }))).toEqual([]);
    expect(findUnreachedDatabases(spec({ tables: undefined, collections: undefined, services: {} }))[0]!.message).toStartWith('database docs is connected');
  });
});
