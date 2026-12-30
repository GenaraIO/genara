import { afterEach, describe, expect, it } from 'bun:test';
import { buildTracer, describeHits, findThing, formatImpact, joinNames, showImpact } from '../src/impact';
import { applyAndPrint } from '../src/setup';
import { readLines } from '../src/apply';
import type { StoredModel } from '../src/language';
import { splitLine } from '../src/lines';
import { setTransport } from '../src/transport';

const at = (type: string, id: string, label?: string) => ({ type, id, ...(label ? { label } : {}) }) as never;
const endpoint = (id: string, serviceId: string, method: string, path: string, more: object = {}) => ({ id, serviceId, method, path, name: `${method} ${path}`, responseDataTypes: [], ...more });

// The library lends books; the web shop calls it and is called by the reports. A nightly job and an event stand beside them.
const STORED: StoredModel = {
  rows: {
    services: [{ id: 's1', name: 'library' }, { id: 's2', name: 'shop' }, { id: 's3', name: 'reports' }],
    databases: [{ id: 'd1', name: 'library' }],
    enums: [{ id: 'n1', name: 'LoanState' }],
    'data-types': [
      { id: 't1', name: 'Loan', fields: [{ name: 'state', dataTypeId: 'STRING', enumId: 'n1' }, { name: 'before', dataTypeId: 't1' }, { name: 'dueOn', dataTypeId: 'DATE', ruleSetId: 'r1' }] },
      { id: 't2', name: 'Member', fields: [{ name: 'loans', dataTypeId: 't1', isArray: true }] },
      { id: 't3', name: 'LateLoan', baseTypeIds: ['t1'], fields: [] },
    ],
    tables: [
      { id: 'b1', name: 'members', databaseId: 'd1', columns: [{ id: 'c0', name: 'id' }] },
      { id: 'b2', name: 'loans', databaseId: 'd1', columns: [{ id: 'c1', name: 'member_id' }, { id: 'c2', name: 'state', enumId: 'n1' }], foreignKeys: [{ columnIds: ['c1'], targetTableId: 'b1' }] },
    ],
    endpoints: [
      endpoint('e1', 's1', 'POST', '/loans', { bodyDatatypeId: 't1', responseDataTypes: [{ httpStatusCode: 201, dataTypeId: 't1' }, { httpStatusCode: 204 }] }),
      endpoint('e2', 's1', 'GET', '/members', { responseDataTypes: [{ httpStatusCode: 200, dataTypeId: 't2', isArray: true }] }),
      endpoint('e3', 's2', 'POST', '/checkout'),
      endpoint('e4', 's2', 'GET', '/account'),
      endpoint('e5', 's3', 'GET', '/usage'),
    ],
    functions: [{ id: 'f1', serviceId: 's1', name: 'remind', inputDataTypeId: 't1' }],
    events: [{ id: 'v1', name: 'loanReturned', payloadDataTypeId: 't1' }],
    'cron-jobs': [{ id: 'j1', name: 'nightly' }],
    actors: [{ id: 'a1', name: 'librarian' }],
    'external-tools': [{ id: 'x1', name: 'stripe' }],
    variables: [{ id: 'w1', key: 'FEE', serviceIds: ['s1'] }],
    collections: [{ id: 'l1', name: 'scans', databaseId: 'd1', dataTypeId: 't1', fields: [{ name: 'meta', fields: [{ name: 'state', enumId: 'n1' }, { name: 'member', reference: { kind: 'table', targetId: 'b1' } }] }] }],
    'rule-sets': [{ id: 'r1', name: 'workday' }],
  },
  connections: [
    { from: at('actor', 'world', 'World'), to: at('endpoint', 'e3') },
    { from: at('actor', 'a1'), to: at('endpoint', 'e1') },
    { from: at('endpoint', 'e1'), to: at('database', 'd1') },
    { from: at('endpoint', 'e2'), to: at('database', 'd1'), access: 'read' },
    { from: at('endpoint', 'e3'), to: at('endpoint', 'e1') },
    { from: at('endpoint', 'e4'), to: at('endpoint', 'e1') },
    { from: at('endpoint', 'e5'), to: at('endpoint', 'e4') },
    { from: at('endpoint', 'e3'), to: at('externalTool', 'x1') },
    { from: at('cronJob', 'j1'), to: at('function', 'f1') },
    { from: at('endpoint', 'e4'), to: at('event', 'v1') },
    { from: at('event', 'v1'), to: at('function', 'f1') },
  ],
};

const { things, trace } = buildTracer(STORED);
const impactOf = (line: string): string[] => formatImpact(trace(findThing(things, splitLine(line))), things).split('\n');

const output = (): { text: () => string; end: () => void } => {
  const write = process.stdout.write;
  let text = '';
  process.stdout.write = ((chunk: string) => ((text += chunk), true)) as never;
  return { text: () => text, end: () => (process.stdout.write = write) };
};

/** The stored model as the API answers it; nothing that is written changes it. */
function serve(model: StoredModel): void {
  setTransport(async (request) => {
    const path = request.path.replace('/project-service/p/', '');
    // The endpoints of one service.
    const service = /^services\/([^/]+)\/endpoints$/.exec(path)?.[1];
    if (request.method !== 'GET') return {};
    if (service) return structuredClone(model.rows.endpoints!.filter((each) => each.serviceId === service || model.rows.services!.some((row) => row.id === each.serviceId && row.name === service)));
    if (path === 'connections') return model.connections;
    return structuredClone(model.rows[path] ?? []);
  });
}

afterEach(() => setTransport(undefined));

describe('genara model impact', () => {
  it('names what uses a type, what calls that, and what lies behind it', () => {
    expect(impactOf('Loan')).toEqual([
      'Loan (type)',
      '  types        Member (loans), LateLoan (base)',
      '  endpoints    library:POST /loans (body, 201)',
      '  functions    library:remind (input)',
      '  events       loanReturned (payload)',
      '  collections  scans (documents)',
      '  callers      librarian calls library:POST /loans',
      '               shop:POST /checkout calls library:POST /loans',
      '               shop:GET /account calls library:POST /loans and sends loanReturned',
      '               nightly starts library:remind',
      '  indirect     library:GET /members uses Member',
      '               World calls shop:POST /checkout',
      '               reports:GET /usage calls shop:GET /account',
    ]);
  });

  it('follows every kind of thing', () => {
    expect(impactOf('enum LoanState').slice(0, 6)).toEqual(['LoanState (enum)', '  types        Loan (state)', '  tables       loans (state)', '  collections  scans (meta.state)', '  indirect     Member, LateLoan, loanReturned use Loan', '               library:POST /loans, remind use Loan']);
    expect(impactOf('rule-set workday')[1]).toBe('  types     Loan (dueOn)');
    expect(impactOf('POST /loans')).toEqual(['library:POST /loans (endpoint)', '  callers   librarian calls library:POST /loans', '            shop calls library:POST /loans', '  indirect  World calls shop:POST /checkout', '            reports:GET /usage calls shop:GET /account']);
    expect(impactOf('service library')).toEqual(['library (service)', '  callers   librarian calls library:POST /loans', '            shop calls library:POST /loans', '            nightly starts library:remind', '  indirect  World calls shop:POST /checkout', '            reports:GET /usage calls shop:GET /account']);
    expect(impactOf('function remind')).toEqual(['library:remind (function)', '  callers  nightly starts library:remind']);
    expect(impactOf('event loanReturned').slice(0, 3)).toEqual(['loanReturned (event)', '  callers   shop:GET /account sends loanReturned', '            library:remind receives loanReturned']);
    expect(impactOf('tool stripe').slice(0, 2)).toEqual(['stripe (tool)', '  callers   shop:POST /checkout calls stripe']);
    expect(impactOf('variable FEE')).toEqual(['FEE (variable)', '  services  library (environment)']);
    expect(impactOf('nightly')).toEqual(['nightly (cron)', '  nothing in the model uses it']);
  });

  it('knows of a table only who works with its database', () => {
    expect(impactOf('table members')).toEqual([
      'members (table)',
      '  tables       loans (member_id)',
      '  collections  scans (meta.member)',
      '  callers      library:POST /loans reads and writes library',
      '               library:GET /members reads library',
      '  The model says who works with the database, not with which table of it, so some of the callers may not touch it.',
    ]);
  });

  it('names the endpoints that let an actor in, and does not go on from there', () => {
    expect(impactOf('librarian')).toEqual(['librarian (actor)', '  endpoints  library:POST /loans (caller)']);
    expect(impactOf('World')).toEqual(['World (actor)', '  endpoints  shop:POST /checkout (caller)']);
  });

  it('finds a thing by its kind, its service, its id or with other capitals, and asks when there are two', () => {
    for (const line of ['type Loan', 'loan', 'data-type Loan', 't1']) expect(findThing(things, splitLine(line)).name).toBe('Loan');
    for (const line of ['library:POST /loans', "'POST /loans'", 'endpoint POST /loans', 'library:remind']) expect(findThing(things, splitLine(line)).service).toBe('library');
    const refuse = (line: string): { message: string; hint?: string } => {
      try {
        return { message: findThing(things, splitLine(line)).name };
      } catch (error) {
        return error as never;
      }
    };
    expect(refuse('library').message).toBe('2 things are called "library"');
    expect(refuse('library').hint).toBe('Say which one:\n  genara model impact service library\n  genara model impact database library');
    expect(refuse('type Lown').message).toBe('nothing in the model is called "type Lown"');
    expect(refuse('type Lown').hint).toStartWith('Close to it: Loan, ');
  });

  it('shortens long lists, names a service once and says where the rest is', () => {
    expect(joinNames(['a:GET /1', 'a:GET /2', 'b:GET /3', 'b:GET /3'])).toBe('a:GET /1, GET /2, b:GET /3');
    expect(joinNames(['1', '2', '3', '4', '5'])).toBe('1, 2, 3, 4, 5');
    expect(joinNames(['1', '2', '3', '4', '5', '6'])).toBe('1, 2, 3, 4 and 2 more');
    const callers = ['1', '2', '3', '4', '5', '6'].map((id) => ({ kind: 'function', id, name: id, reasons: [{ does: 'reads and writes', of: 'library' }] }));
    expect(describeHits(callers, things)).toEqual(['1, 2, 3, 4 and 2 more read and write library']);
    expect(formatImpact({ kind: 'database', id: 'd1', name: 'library', users: [], callers, indirect: [] }, things)).toEndWith('\n  --json lists every one.');
  });

  it('reads the model of the project', async () => {
    serve(STORED);
    const { text, end } = output();
    await showImpact(['tool', 'stripe'], 'p').finally(end);
    expect(text()).toStartWith('stripe (tool)\n  callers   shop:POST /checkout calls stripe\n');
  });
});

describe('genara model apply', () => {
  const run = async (line: string, plan = false): Promise<string> => {
    const { text, end } = output();
    await applyAndPrint(readLines({ [line.split(' ')[0]!]: [splitLine(line).slice(1)] }), 'p', plan).finally(end);
    return text();
  };

  it('names the callers of what it changed, without the actors', async () => {
    serve(STORED);
    expect(await run('add type Loan state:LoanState', true)).toContain(
      'callers of what the file names:\n  shop:POST /checkout calls library:POST /loans\n  shop:GET /account calls library:POST /loans and sends loanReturned\n  nightly starts library:remind\n  library:remind receives loanReturned\n  indirect: reports:GET /usage calls shop:GET /account\n',
    );
  });

  it('goes from an enum to the callers of the endpoints that take it, and lists them for programs', () => {
    const { callers, indirect } = buildTracer(STORED).traceCallers([{ resource: 'enums', id: 'n1' }]);
    expect(describeHits(callers, things)).toEqual(['shop:POST /checkout calls library:POST /loans', 'shop:GET /account calls library:POST /loans and sends loanReturned', 'nightly starts library:remind', 'library:remind receives loanReturned']);
    expect(indirect.map(({ name }) => name)).toEqual(['reports:GET /usage']);
  });

  it('says nothing about an entry that stayed the same, and names who called what is deleted', async () => {
    serve(STORED);
    expect(await run('add type Loan state:LoanState')).toBe('nothing applied, 1 unchanged\n');
    expect(await run('delete endpoint POST /loans')).toContain('callers of what changed, look at their code:\n  shop calls library:POST /loans\n  indirect: reports:GET /usage calls shop:GET /account\n');
  });
});
