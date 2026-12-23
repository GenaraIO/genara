import { describe, expect, it } from 'bun:test';
import type { ProjectSpecification } from '@genara-io/model';
import { findEmptyServices, findModelWarnings, findUnreachedDatabases } from '../../src/spec/model-warnings';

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
  it('names each database no service reaches, what it holds, and databases link, which works locally and on the platform', () => {
    const warning = (database: string, content: string) =>
      [
        `database ${database} (${content}) is connected to no service, so no service gets a client or models for it. Connect it, once app has an endpoint:`,
        `  genara model databases link ${database} --service app --access readwrite`,
        'or draw a workflow arrow from app to the database in genara studio.',
      ].join('\n');
    expect(findUnreachedDatabases(spec()).map((entry) => entry.message)).toEqual([warning('docs', '1 collection'), warning('library', '3 tables')]);
  });

  it('says nothing about a database a workflow arrow connects to a service', () => {
    expect(findUnreachedDatabases(spec({ workflows: arrow('db-library') })).map((warning) => warning.message.split(' (')[0])).toEqual(['database docs']);
  });

  it('leaves the service open when there are several or none, and the content out when the database is empty', () => {
    const several = findUnreachedDatabases(spec({ services: { a: { name: 'orders' }, b: { name: 'billing' } }, databases: { e: { name: 'empty' } }, workflows: undefined }));
    expect(several).toEqual([
      {
        message:
          'database empty is connected to no service, so no service gets a client or models for it. Connect it, once <service> has an endpoint:\n' +
          '  genara model databases link empty --service <service> --access readwrite\n' +
          'or draw a workflow arrow from <service> to the database in genara studio.',
      },
    ]);
    expect(findUnreachedDatabases(spec({ services: undefined, databases: undefined }))).toEqual([]);
    expect(findUnreachedDatabases(spec({ tables: undefined, collections: undefined, services: {} }))[0]!.message).toStartWith('database docs is connected');
  });
});

describe('findEmptyServices', () => {
  it('names each service with no endpoint and no process, and the command that adds one (benchmark)', () => {
    const empty = spec({ services: { 'svc-app': { name: 'app' }, 'svc-clinic': { name: 'clinic' }, 'svc-worker': { name: 'worker' } }, processes: { p: { serviceId: 'svc-worker' } } });
    expect(findEmptyServices(empty).map((warning) => warning.message)).toEqual([
      'service clinic has no endpoint, so it renders as an empty app: no routes, no database client. Model its endpoints before you write code:\n' +
        '  genara model endpoints create --service clinic --name <name> --method GET --path /<path>',
    ]);
  });

  it('comes before the database warnings', () => {
    const messages = findModelWarnings(spec({ endpoints: {} })).map((warning) => warning.message.split(' ').slice(0, 2).join(' '));
    expect(messages).toEqual(['service app', 'database docs', 'database library']);
  });
});
