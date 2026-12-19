import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-model-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;

const { prepareData } = await import('../../src/server/data');
const { buildSlug, createProject, listDataTypeRows, listVersionRows, pickFreeSlug } = await import('../../src/projects');
const { createService } = await import('../../src/modeling/services');
const { createDataType, deleteDataType, parseFieldLines, findDataTypeReferences } = await import('../../src/modeling/data-types');
const { createEndpoint, deleteEndpoint, parseResponseLines } = await import('../../src/modeling/endpoints');
const { ModelingError } = await import('../../src/modeling/errors');

let projectId = '';
let serviceId = '';

beforeAll(async () => {
  await prepareData(['genara-db']);
  projectId = (await createProject({ name: 'Demo', folder: join(dir, 'demo') })).id;
  serviceId = (await createService(projectId, { name: 'api' })).id;
});

describe('project slugs', () => {
  it('turns a name into a URL name', () => {
    expect(buildSlug('E-Commerce Backend!')).toBe('e-commerce-backend');
    expect(buildSlug('  ##  ')).toBe('project');
    expect(buildSlug('x'.repeat(80))).toHaveLength(60);
  });

  it('counts up when the plain slug is taken, and the database keeps slugs unique', async () => {
    const first = await createProject({ name: 'Twin', folder: join(dir, 'twin-1') });
    const second = await createProject({ name: 'Twin', folder: join(dir, 'twin-2') });
    expect([first.slug, second.slug]).toEqual(['twin', 'twin-2']);
    expect(await pickFreeSlug('Twin')).toBe('twin-3');
  });
});

describe('field and response lines', () => {
  it('reads marks for list, nullable and required', () => {
    expect(parseFieldLines('title: STRING!\n\ntags: STRING[]\nowner: Person?')).toEqual([
      { name: 'title', typeName: 'STRING', isArray: false, isNullable: false, isRequired: true },
      { name: 'tags', typeName: 'STRING', isArray: true, isNullable: false, isRequired: false },
      { name: 'owner', typeName: 'Person', isArray: false, isNullable: true, isRequired: false },
    ]);
    expect(() => parseFieldLines('title STRING')).toThrow('does not read like');
    expect(() => parseFieldLines('a: STRING\na: INTEGER')).toThrow('twice');
  });

  it('reads responses with status and list mark', () => {
    expect(parseResponseLines('200 Invoice[]\n\n404 Err')).toEqual([
      { status: 200, typeName: 'Invoice', isArray: true },
      { status: 404, typeName: 'Err', isArray: false },
    ]);
    expect(() => parseResponseLines('ok Invoice')).toThrow('does not read like');
    expect(() => parseResponseLines('999 Invoice')).toThrow('does not read like');
  });
});

describe('data types', () => {
  it('creates a type with fields that point at predefined types and at other types', async () => {
    await createDataType(projectId, { name: 'Person', fields: parseFieldLines('name: STRING!') });
    await createDataType(projectId, { name: 'Invoice', fields: parseFieldLines('number: INTEGER!\nowner: Person?\nitems: Invoice[]') });
    const rows = await listDataTypeRows(projectId);
    expect(rows.find((row) => row.name === 'Invoice')?.fields).toBe('items: Invoice[], number: INTEGER!, owner: Person?');
  });

  it('refuses bad names, predefined names, duplicates and unknown field types', async () => {
    await expect(createDataType(projectId, { name: '1x' })).rejects.toBeInstanceOf(ModelingError);
    await expect(createDataType(projectId, { name: 'string' })).rejects.toThrow('predefined');
    await expect(createDataType(projectId, { name: 'Person' })).rejects.toThrow('exists');
    await expect(createDataType(projectId, { name: 'Broken', fields: parseFieldLines('a: Missing') })).rejects.toThrow('no data type called Missing');
    await expect(createDataType('nope', { name: 'Z' })).rejects.toThrow('Project not found');
  });

  it('refuses to delete a type that a field or an endpoint still uses', async () => {
    const person = (await createDataType(projectId, { name: 'Owner2' })).id;
    await createDataType(projectId, { name: 'Holder', fields: parseFieldLines('o: Owner2') });
    expect(await findDataTypeReferences(projectId, person)).toEqual(['field o of Holder']);
    await expect(deleteDataType(projectId, person)).rejects.toThrow('Still in use by field o of Holder');
    await expect(deleteDataType(projectId, 'gone')).rejects.toThrow('not found');
  });

  it('deletes an unused type and keeps its last state in the history', async () => {
    const created = await createDataType(projectId, { name: 'Temp', fields: parseFieldLines('x: STRING') });
    await deleteDataType(projectId, created.id);
    const actions = (await listVersionRows(projectId)).filter((row) => row.entityId === created.id).map((row) => `${row.entity}:${row.version}`);
    expect(actions.sort()).toEqual(['DATA_TYPE:1', 'DATA_TYPE:2']);
  });
});

describe('endpoints', () => {
  it('creates an endpoint with typed inputs and responses, and keeps method and path unique', async () => {
    const created = await createEndpoint(projectId, serviceId, {
      name: 'createInvoice', method: 'POST', path: '/:id/invoices', body: 'Invoice', pathParam: 'Person',
      responses: parseResponseLines('201 Invoice\n400 Person[]'),
    });
    expect(created.path).toBe('/:id/invoices');
    await expect(createEndpoint(projectId, serviceId, { name: 'again', method: 'POST', path: '/:id/invoices' })).rejects.toThrow('already');
  });

  it('refuses a body on GET, braces in a path, unknown types, services and methods', async () => {
    await expect(createEndpoint(projectId, serviceId, { name: 'x', method: 'GET', path: '/x', body: 'Invoice' })).rejects.toThrow('Only POST');
    await expect(createEndpoint(projectId, serviceId, { name: 'x', method: 'GET', path: '/{id}' })).rejects.toThrow('braces');
    await expect(createEndpoint(projectId, serviceId, { name: 'x', method: 'GET', path: '/x', queryParam: 'Missing' })).rejects.toThrow('No data type called Missing');
    await expect(createEndpoint(projectId, 'nope', { name: 'x', method: 'GET', path: '/x' })).rejects.toThrow('Service not found');
    await expect(createEndpoint(projectId, serviceId, { name: 'x', method: 'TRACE', path: '/x' })).rejects.toThrow('Unknown HTTP method');
    await expect(createEndpoint(projectId, serviceId, { name: '', method: 'GET', path: '/x' })).rejects.toThrow('The name needs');
  });

  it('blocks a delete of a type used by an endpoint and deletes an endpoint', async () => {
    const invoice = (await listDataTypeRows(projectId)).find((row) => row.name === 'Invoice')!;
    const typeId = invoice.delete.split('/')[4]!;
    await expect(deleteDataType(projectId, typeId)).rejects.toThrow('endpoint createInvoice');
    const endpoint = await createEndpoint(projectId, serviceId, { name: 'listAll', method: 'GET', path: '/all' });
    await deleteEndpoint(projectId, endpoint.id);
    await expect(deleteEndpoint(projectId, endpoint.id)).rejects.toThrow('Endpoint not found');
  });
});
