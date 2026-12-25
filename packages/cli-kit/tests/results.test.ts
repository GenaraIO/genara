import { describe, expect, it } from 'bun:test';
import { formatAge, formatResult, resultMode, toYaml } from '../src/results';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const tables = [
  { id: 'ef1bbf00-a8d2-457c-bfab-09d6d05cb618', projectId: 'p', name: 'project', description: 'the projects, a long text that a list leaves out', columns: [{ n: 1 }, { n: 2 }, { n: 3 }], createdAt: '2026-11-27T12:00:00Z' },
  { id: '7e5b2955-b798-48ca-b733-1bf5bee5de93', projectId: 'p', name: 'service', description: 'services', columns: [{ n: 1 }], createdAt: '2026-12-20T11:00:00Z' },
];

describe('the short form of an answer', () => {
  it('prints a list as a table: name, id, a few short fields, the age; never the long ones', () => {
    expect(formatResult(tables, 'table', { now: NOW }).split('\n')).toEqual([
      'NAME      ID                                     COLUMNS   AGE',
      'project   ef1bbf00-a8d2-457c-bfab-09d6d05cb618   3         23d',
      'service   7e5b2955-b798-48ca-b733-1bf5bee5de93   1         1h',
    ]);
  });

  it('keeps both ends of a connection, however long they are', () => {
    const rows = ['GET /a', 'GET /the/path/of/an/endpoint/that/is/longer/than/a/cell'].map((label, index) => ({ id: `cn_${index}`, from: { type: 'endpoint', id: 'e', label }, to: { type: 'database', id: 'd', label: 'shop' } }));
    expect(formatResult(rows, 'table')).toContain('longer/than/a/cell');
  });

  it('reads a page, says how much is left out, and says so when the list is empty', () => {
    expect(formatResult({ data: tables.slice(0, 1), total: 5 }, 'table', { now: NOW })).toEndWith('\n1 of 5');
    expect(formatResult([], 'table')).toBe('nothing found');
    expect(formatResult(null, 'table')).toBe('done');
  });

  it('cuts columns from the right to fit the width, but keeps name and id', () => {
    const lines = formatResult(tables, 'table', { now: NOW, width: 50 }).split('\n');
    expect(lines[0]).toBe('NAME      ID');
  });

  it('puts the slug a person types right after the name, the ids of other entries last', () => {
    const projects = [
      { id: '4429d84d-066a-4f10-9d2a-7fe4f1fc72a4', name: 'Shop', architecture: 'microservice', namespaceId: '308fb462-498e-4237-bd7f-f75c70b0d4c9', slug: 'shop', createdAt: '2026-12-19T12:00:00Z' },
      { id: '56e5df9c-53a4-4c11-9b38-9099a5bea3c1', name: 'Blog', architecture: 'monolith', namespaceId: '4ba5727b-e939-443e-8809-5d1d1aff9d58', slug: 'blog', createdAt: '2026-12-19T12:00:00Z' },
    ];
    const lines = formatResult(projects, 'table', { now: NOW }).split('\n');
    expect(lines[0]).toBe('NAME   SLUG   ID                                     ARCHITECTURE   NAMESPACE                              AGE');
    expect(formatResult(projects, 'table', { now: NOW, width: 60 }).split('\n')[0]).toBe('NAME   SLUG   ID');
  });

  it('prints one entry as its set fields, a nested list as a table below it', () => {
    const text = formatResult({ id: 'x1', projectId: 'p', name: 'Order', declarationStyle: null, fields: [{ id: 'f1', name: 'total', dataTypeId: 'DOUBLE' }, { id: 'f2', name: 'note', dataTypeId: 'STRING' }] }, 'table');
    expect(text.split('\n')).toEqual(['id: x1', 'name: Order', 'fields:', '  NAME    ID   DATA TYPE', '  total   f1   DOUBLE', '  note    f2   STRING']);
  });
});

describe('--details and --json', () => {
  it('picks the mode from the global options', () => {
    expect(resultMode({ json: true, details: true })).toBe('json');
    expect(resultMode({ details: true })).toBe('details');
    expect(resultMode({})).toBe('table');
  });

  it('prints everything as YAML, strings quoted only where YAML would misread them', () => {
    expect(toYaml({ id: '0ba0a27a-b5cc', count: 3, flag: 'yes', at: '2026-10-02T18:07:07Z', text: 'a — b', empty: [], list: [{ a: 1, b: 'x' }, 'plain'], nested: { deep: null } })).toBe(
      ['id: 0ba0a27a-b5cc', 'count: 3', 'flag: "yes"', 'at: "2026-10-02T18:07:07Z"', 'text: a — b', 'empty: []', 'list:', '- a: 1', '  b: x', '- plain', 'nested:', '  deep: null'].join('\n'),
    );
    expect(toYaml({ num: '42', colon: 'a: b', lines: 'one\ntwo' })).toBe('num: "42"\ncolon: "a: b"\nlines: |-\n  one\n  two');
    expect(formatResult({ a: 1 }, 'json')).toBe('{\n  "a": 1\n}');
  });

  it('counts the age as kubectl does', () => {
    expect(formatAge('2026-12-20T11:59:30Z', NOW)).toBe('30s');
    expect(formatAge('2026-12-18T12:00:00Z', NOW)).toBe('2d');
  });
});

describe('the columns of a list', () => {
  it('stay when the entries share a value, and go when all are empty or point at the same owner', async () => {
    const { formatTable } = await import('../src/results');
    const service = '237d8599-4cb0-4acf-9ebd-452fbc790d8f';
    const rows = [
      { id: '52e17ae9-0ad8-4066-89f8-7aa54c14f9d4', name: 'listPets', method: 'GET', path: '/pets', serviceId: service, bodyDatatypeId: null },
      { id: '9398eb45-05f6-4492-aa3c-12233d1c83c9', name: 'getPet', method: 'GET', path: '/pets', serviceId: service, bodyDatatypeId: null },
    ];
    const header = formatTable(rows, 200).split('\n')[0]!;
    expect(header).toContain('METHOD');
    expect(header).toContain('PATH');
    expect(header).not.toContain('SERVICE');
    expect(header).not.toContain('BODY');
  });
});
