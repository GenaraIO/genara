import { describe, expect, it } from 'bun:test';
import { connectionIdOf, type ProjectSpecification } from '@genara-io/model';
import { findEmptyServices, findGraphWarnings, findModelWarnings, findUnreachedDatabases, findUnusedElements } from '../../src/spec/model-warnings';

const table = (databaseId: string) => ({ databaseId, name: 't', columns: [], foreignKeys: [] });
const spec = (extra: Record<string, unknown> = {}) =>
  ({
    services: { 'svc-app': { name: 'app' } },
    endpoints: { 'ep-list': { serviceId: 'svc-app', method: 'GET', path: '/books' } },
    functions: {},
    databases: { 'db-library': { name: 'library' }, 'db-docs': { name: 'docs', kind: 'collection' } },
    tables: { t1: table('db-library'), t2: table('db-library'), t3: table('db-library') },
    collections: { c1: { databaseId: 'db-docs' } },
    connections: {},
    flows: {},
    ...extra,
  }) as unknown as ProjectSpecification;

const listToLibrary = connectionIdOf({ type: 'endpoint', id: 'ep-list' }, { type: 'database', id: 'db-library' });
const reaching = (databaseId: string) => ({
  [connectionIdOf({ type: 'endpoint', id: 'ep-list' }, { type: 'database', id: databaseId })]: { from: { type: 'endpoint', id: 'ep-list' }, to: { type: 'database', id: databaseId } },
});
const drawing = (connectionId: string) => ({
  f1: { name: 'Books', nodes: { a: { ref: { type: 'endpoint', id: 'ep-list' }, position: { x: 0, y: 0 } }, b: { ref: { type: 'database', id: 'db-library' }, position: { x: 1, y: 0 } } }, edges: { e: { connectionId, fromNode: 'a', toNode: 'b' } } },
});

describe('findUnreachedDatabases', () => {
  it('names each database no endpoint or function reaches, what it holds, and the connections command with an endpoint of the project', () => {
    const warning = (database: string, content: string) =>
      [
        `database ${database} (${content}) is connected to no endpoint or function, so no service gets a client or models for it. Connect the endpoints and functions that use it, on the flow that explains why:`,
        `  genara model connections "GET /books" ${database} --access readwrite --flow <flow>`,
      ].join('\n');
    expect(findUnreachedDatabases(spec()).map((entry) => entry.message)).toEqual([warning('docs', '1 collection'), warning('library', '3 tables')]);
  });

  it('says nothing about a database a connection reaches', () => {
    expect(findUnreachedDatabases(spec({ connections: reaching('db-library') })).map((warning) => warning.message.split(' (')[0])).toEqual(['database docs']);
  });

  it('leaves the caller open when there is no endpoint, and the content out when the database is empty', () => {
    const empty = findUnreachedDatabases(spec({ endpoints: {}, databases: { e: { name: 'empty' } }, connections: undefined }));
    expect(empty).toEqual([
      {
        message:
          'database empty is connected to no endpoint or function, so no service gets a client or models for it. Connect the endpoints and functions that use it, on the flow that explains why:\n' +
          '  genara model connections <endpoint or function> empty --access readwrite --flow <flow>',
      },
    ]);
    expect(findUnreachedDatabases(spec({ services: undefined, databases: undefined }))).toEqual([]);
  });
});

describe('findEmptyServices', () => {
  it('names each service with no endpoint and no function, and the command that adds one (benchmark)', () => {
    const empty = spec({ services: { 'svc-app': { name: 'app' }, 'svc-clinic': { name: 'clinic' }, 'svc-worker': { name: 'worker' } }, functions: { p: { serviceId: 'svc-worker' } } });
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

describe('findUnusedElements', () => {
  it('names what nothing is connected to, one warning per reason with the command that connects it', () => {
    const unused = spec({
      connections: reaching('db-library'),
      actors: { w: { name: 'World', identity: { kind: 'public' } }, a: { name: 'Back office', identity: { kind: 'role', role: 'office' } } },
      events: { e: { name: 'order.placed' }, f: { name: 'order.paid' } },
    });
    expect(findUnusedElements(unused).map((warning) => warning.message)).toEqual([
      '1 actor calls nothing: Back office. Connect what is missing, or delete what is not needed:\n  genara model connections "Back office" "GET /<path>" --flow <flow>',
      '2 events are neither sent nor received: order.paid, order.placed. Connect what is missing, or delete what is not needed:\n  genara model connections <endpoint or function> order.paid --flow <flow>',
      '1 endpoint is called by nobody and stays closed: GET /books. Connect what is missing, or delete what is not needed:\n  genara model connections <caller> "GET /books" --flow <flow>',
    ]);
  });
});

describe('findGraphWarnings', () => {
  it('names the connections no flow draws in one warning, and none once a flow draws them', () => {
    const [warning] = findGraphWarnings(spec({ connections: reaching('db-library') }));
    expect(warning!.message.split('\n')[0]).toBe(`1 connection no flow draws, so nothing explains why the access exists: ${listToLibrary}.`);
    expect(findGraphWarnings(spec({ connections: reaching('db-library'), flows: drawing(listToLibrary) }))).toEqual([]);
  });
});
