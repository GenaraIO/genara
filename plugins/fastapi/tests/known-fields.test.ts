import { afterAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import { runStack } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import { stack } from './fixtures';
import { findPython, runRuff } from './python';

const mini = MINI_SPEC as unknown as Record<string, Record<string, Record<string, unknown>>>;
const NAMES = ['name', '_id', '__v', 'model_config', 'model_dump', 'model_fields', 'class', 'constructor'];
const field = (parent: string, name: string, more: object = {}): [string, object] => [`${parent}-${name}`, { ...mini.fields!['f-1'], id: `${parent}-${name}`, name, parentDataTypeId: parent, dataTypeId: 'dt-string', isRequired: false, isArray: false, ...more }];
const type = (id: string, name: string): [string, object] => [id, { ...mini.dataTypes!['dt-invoice'], id, name }];
const route = (id: string, method: string, more: object): [string, object] => [id, { ...mini.endpoints!['e-1'], id, name: id, method, path: `/${id}`, ...more }];

const SPEC = {
  ...mini,
  dataTypes: { ...mini.dataTypes, ...Object.fromEntries([type('dt-line', 'Line'), type('dt-item', 'Item'), type('dt-trace', 'Trace'), type('dt-key', 'Key')]) },
  fields: Object.fromEntries([field('dt-line', '_id'), ...NAMES.map((name) => field('dt-item', name)), field('dt-item', 'lines', { dataTypeId: 'dt-line', isArray: true }), field('dt-trace', 'trace'), field('dt-trace', 'X-Trace-Id'), ...['_id', 'model_config', 'class', 'customerId', 'order-id'].map((name) => field('dt-key', name, { isRequired: true }))]),
  endpoints: Object.fromEntries([route('body', 'POST', { bodyDatatypeId: 'dt-item' }), route('form', 'POST', { formDatatypeId: 'dt-line' }), route('query', 'GET', { queryParamDatatypeId: 'dt-line', headerDatatypeId: 'dt-trace' }), route('path', 'GET', { path: '/path/:_id/:model_config/:class/:customerId/:order-id', pathParamDatatypeId: 'dt-key' })]),
  endpointResponseDataTypeAssociations: Object.fromEntries([['body', 'dt-item'], ['form', 'dt-line'], ['query', 'dt-line'], ['path', 'dt-key']].map(([endpointId, dataTypeId]) => [endpointId, { endpointId, dataTypeId, httpStatusCode: 200 }])),
};

// Asks the app each request of standard input and prints the status and the answer of each.
const ASK = `import json, sys
from fastapi.testclient import TestClient
from app.main import app
client = TestClient(app)
answers = [client.request(method, path, **options) for method, path, options in json.load(sys.stdin)]
print(json.dumps([[answer.status_code, answer.json()] for answer in answers]))
`;

// The same types as classes of SQLModel, all of them or only the one inside the other.
const inSqlmodel = (...ids: string[]) => ({ ...SPEC, dataTypes: Object.fromEntries(Object.entries(SPEC.dataTypes as Record<string, object>).map(([id, each]) => [id, ids.includes(id) ? { ...each, declarationStyle: 'sqlmodel', declarationStylePlugin: 'genara/sqlmodel' } : each])) });

const root = mkdtempSync(join(tmpdir(), 'fastapi-known-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('the fields of a request', () => {
  it.each([
    ['pydantic', SPEC],
    ['sqlmodel', inSqlmodel('dt-item', 'dt-line')],
    ['sqlmodel inside pydantic', inSqlmodel('dt-line')],
  ])('have the names of the model, and any other answers 422, but not among the headers: %s', async (name, spec) => {
    const folder = join(root, name.replaceAll(' ', '-'));
    const store = new MemoryStore();
    expect((await runStack(store, stack(spec as never, spec !== SPEC))).errors).toEqual([]);
    for (const path of store.list().filter((each) => each.startsWith('services/billing-api/app/'))) {
      const target = join(folder, path.slice('services/billing-api/'.length));
      mkdirSync(dirname(target), { recursive: true });
      // Behind the docstring of a handler, whose parameter it answers.
      writeFileSync(target, path.endsWith('routes.py') ? store.read(path)!.replace(/(\((?:\w+: str, )*(body|form|query|path): [\s\S]*?""".*?""")/g, '$1\n    return $2') : store.read(path)!);
    }
    expect(runRuff(join(folder, 'app/known_fields.py'))).toBe('clean');

    const known = { ...Object.fromEntries(NAMES.map((name) => [name, 'x'])), lines: [{ _id: '1' }] };
    const requests = [
      ['POST', '/body', { json: known }],
      ['POST', '/body', { json: { other: 1, lines: [{ more: 1 }] } }],
      ['POST', '/form', { data: { _id: '1' } }],
      ['POST', '/form', { data: { other: '1' } }],
      ['GET', '/query', { params: { _id: '1' }, headers: { trace: 't', 'x-other': '1' } }],
      ['GET', '/query', { params: { other: '1' } }],
      ['GET', '/path/a/b/c/d/e', {}],
    ];
    const python = findPython(['fastapi[standard]>=0.122,<1', 'pydantic>=2.12,<3', 'sqlmodel>=0.0.22,<1', 'mypy'], ['fastapi', 'pydantic', 'httpx', 'sqlmodel', 'mypy']);
    const result = Bun.spawnSync([...python, '-c', ASK], { cwd: folder, stdin: Buffer.from(JSON.stringify(requests)) });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    const answers = JSON.parse(result.stdout.toString()) as [number, { detail?: { loc: unknown[]; type: string }[] }][];
    const refusals = answers.map(([status, answer]) => (status === 422 ? answer.detail!.map(({ loc, type: kind }) => `${kind} ${loc.join('.')}`) : answer));
    expect(refusals).toEqual([
      known,
      ['extra_forbidden body.lines.0.more', 'extra_forbidden body.other'],
      { _id: '1' },
      ['extra_forbidden body.other'],
      { _id: '1' },
      ['extra_forbidden query.other'],
      { _id: 'a', model_config: 'b', class: 'c', customerId: 'd', 'order-id': 'e' },
    ] as never);
    const mypy = Bun.spawnSync([...python, '-m', 'mypy', '--strict', '--no-color-output', '--cache-dir', join(root, 'mypy-cache'), 'app/known_fields.py'], { cwd: folder });
    expect(mypy.stdout.toString()).toStartWith('Success');
  }, 120_000);
});
