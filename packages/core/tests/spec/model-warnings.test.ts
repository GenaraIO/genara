import { describe, expect, it } from 'bun:test';
import { connectionIdOf, type ProjectSpecification } from '@genara-io/model';
import { findEmptyServices, findGraphWarnings, findModelWarnings, findUncheckedPatterns, findUnreachedDatabases, findUnusedDataTypes, findUnusedElements } from '../../src/spec/model-warnings';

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
  it('names each database no endpoint or function reaches, what it holds, and the connections command for the service', () => {
    const warning = (database: string, content: string) =>
      [
        `database ${database} (${content}) is connected to no endpoint or function, so no service gets a client or models for it. Connect what uses it, an endpoint, a function or a whole service:`,
        `  genara model connect app ${database}`,
      ].join('\n');
    expect(findUnreachedDatabases(spec()).map((entry) => entry.message)).toEqual([warning('docs', '1 collection'), warning('library', '3 tables')]);
  });

  it('says nothing about a database a connection reaches', () => {
    expect(findUnreachedDatabases(spec({ connections: reaching('db-library') })).map((warning) => warning.message.split(' (')[0])).toEqual(['database docs']);
  });

  it('leaves the content out when the database is empty', () => {
    const empty = findUnreachedDatabases(spec({ endpoints: {}, databases: { e: { name: 'empty' } }, connections: undefined }));
    expect(empty).toEqual([
      {
        message:
          'database empty is connected to no endpoint or function, so no service gets a client or models for it. Connect what uses it, an endpoint, a function or a whole service:\n' +
          '  genara model connect app empty',
      },
    ]);
    expect(findUnreachedDatabases(spec({ services: undefined, databases: undefined }))).toEqual([]);
  });
});

describe('findUnusedDataTypes', () => {
  const types = {
    endpoints: { e: { serviceId: 'svc-app', method: 'POST', path: '/books', bodyDatatypeId: 'dt-input' } },
    dataTypes: { 'dt-input': { name: 'BookInput' }, 'dt-part': { name: 'Part' }, 'dt-base': { name: 'Base' }, 'dt-own': { name: 'CreateBookInput' }, 'dt-text': { name: 'STRING', isPredefined: true } },
    fields: { f1: { parentDataTypeId: 'dt-input', dataTypeId: 'dt-part' }, f2: { parentDataTypeId: 'dt-own', dataTypeId: 'dt-own' } },
    derivations: { d1: { dataTypeId: 'dt-input', baseDataTypeId: 'dt-base' } },
  };

  it('names the types no endpoint, field or other element refers to (benchmark)', () => {
    const [warning, ...others] = findUnusedDataTypes(spec(types));
    expect(others).toEqual([]);
    expect(warning!.message).toStartWith('1 data type is used by nothing, so no request is checked against it: CreateBookInput.');
    expect(findModelWarnings(spec(types)).map((each) => each.message)).toContain(warning!.message);
  });

  it('says nothing about a used type, nor in a project without endpoints', () => {
    expect(findUnusedDataTypes(spec({ ...types, functions: { f: { inputDataTypeId: 'dt-own' } } }))).toEqual([]);
    expect(findUnusedDataTypes(spec({ ...types, endpoints: {} }))).toEqual([]);
    expect(findUnusedDataTypes(spec())).toEqual([]);
  });
});

describe('findEmptyServices', () => {
  it('names each service with no endpoint and no function, and the command that adds one (benchmark)', () => {
    const empty = spec({ services: { 'svc-app': { name: 'app' }, 'svc-clinic': { name: 'clinic' }, 'svc-worker': { name: 'worker' } }, functions: { p: { serviceId: 'svc-worker' } } });
    expect(findEmptyServices(empty).map((warning) => warning.message)).toEqual([
      'service clinic has no endpoint, so it renders as an empty app: no routes, no database client. Model its endpoints before you write code:\n' +
        '  genara model add endpoint clinic GET /<path> 200 <type>',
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
      '1 actor calls nothing: Back office. Connect what is missing, or delete what is not needed:\n  genara model connect "Back office" "GET /<path>"',
      '2 events are neither sent nor received: order.paid, order.placed. Connect what is missing, or delete what is not needed:\n  genara model connect <endpoint or function> order.paid',
      '1 endpoint is called by nobody and stays closed: GET /books. Connect what is missing, or delete what is not needed:\n  genara model connect <caller> "GET /books"',
    ]);
  });

  it('names one command for the closed endpoints of a whole service', () => {
    const endpoint = (path: string) => ({ ...Object.values(spec().endpoints!)[0]!, path });
    const closed = findUnusedElements(spec({ connections: {}, endpoints: { a: endpoint('/a'), b: endpoint('/b') } as never })).map((warning) => warning.message);
    expect(closed).toEqual([expect.stringMatching(/^2 endpoints are called by nobody and stay closed: GET \/a, GET \/b\./)]);
    expect(closed[0]).toEndWith('\n  genara model connect World app');
  });
});

describe('findUncheckedPatterns', () => {
  const field = (parentDataTypeId: string, pattern?: string) => ({ name: 'code', parentDataTypeId, dataTypeId: 'dt-string', ...(pattern === undefined ? {} : { constraints: { pattern } }) });
  const dataTypes = { a: { name: 'NoteInput' }, b: { name: 'Note' } };

  it('names a pattern the code leaves out once, with the fields that have it and the reason', () => {
    const lookahead = '^(?=.*[0-9])[a-z0-9]+$';
    const found = findUncheckedPatterns(spec({ dataTypes, fields: { f1: field('a', lookahead), f2: field('b', lookahead) } })).map((warning) => warning.message);
    expect(found).toHaveLength(1);
    expect(found[0]).toStartWith(`the code does not check the pattern ${lookahead} of Note.code, NoteInput.code, any text passes: `);
    expect(found[0]).toContain('lookahead');
  });

  it('says nothing about a pattern every language runs, or a field without one', () => {
    expect(findUncheckedPatterns(spec({ dataTypes, fields: { f1: field('a', '^[A-Z]{4}$'), f2: field('b') } }))).toEqual([]);
  });
});

describe('findGraphWarnings', () => {
  it('names the connections no flow draws in one warning, and none once a flow draws them', () => {
    const [warning] = findGraphWarnings(spec({ connections: reaching('db-library') }));
    expect(warning!.message.split('\n')).toEqual([
      '1 connection not yet documented by a flow. A flow helps people understand why a connection exists; the code does not need it. To see which, and to draw one:',
      '  genara model connections list --unflowed',
      '  genara model flows add <flow> <from> <to>',
    ]);
    expect(findGraphWarnings(spec({ connections: reaching('db-library'), flows: drawing(listToLibrary) }))).toEqual([]);
  });
});
