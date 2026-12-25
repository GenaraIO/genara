import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-endpoints-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');
const { endpointListResponseSchema } = await import('../../src/schemas/endpoint');

type Endpoint = { id: string; name: string; method: string; path: string; bodyDatatypeId: string | null; denyAll?: boolean; responseDataTypes: { httpStatusCode: number; dataTypeId: string; isArray: boolean }[] };

let projectId = '';
let slug = '';
let serviceId = '';
let userTypeId = '';
let errorTypeId = '';

const base = () => `project/${slug}/services/${serviceId}/endpoints`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Endpoints');
  projectId = project.id;
  slug = project.slug;
  serviceId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'api' })).id;
  userTypeId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'User', fields: [] })).id;
  errorTypeId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'ErrorBody', fields: [] })).id;
});

describe('endpoint routes', () => {
  it('creates an endpoint with parameter types and responses, then reads and lists it', async () => {
    const made = await call('POST', base(), {
      name: 'Create user', method: 'POST', path: '/users', description: 'Adds one',
      bodyDatatypeId: userTypeId,
      responseDataTypes: [{ dataTypeId: userTypeId, httpStatusCode: 201 }, { dataTypeId: errorTypeId, httpStatusCode: 400, isArray: true }],
    });
    expect(made.status).toBe(201);
    const endpoint = bodyOf<Endpoint>(made);
    expect(endpoint.bodyDatatypeId).toBe(userTypeId);
    expect(endpoint.responseDataTypes.map((row) => `${row.httpStatusCode}:${row.isArray}`)).toEqual(['201:false', '400:true']);
    expect(bodyOf<Endpoint>(await call('GET', `${base()}/${endpoint.id}`)).path).toBe('/users');
    expect(bodyOf<Endpoint[]>(await call('GET', base())).map((row) => row.name)).toContain('Create user');
  });

  it('answers with a predefined type, keeps it through a restore, and refuses one nobody knows', async () => {
    const made = await call('POST', base(), { name: 'Token', method: 'GET', path: '/token', responseDataTypes: [{ dataTypeId: 'string', isPredefinedDataType: true, httpStatusCode: 200, isArray: true }] });
    expect(made.status).toBe(201);
    const { id } = bodyOf<Endpoint>(made);
    const answer = { httpStatusCode: 200, dataTypeId: 'STRING', isPredefinedDataType: true, isArray: true };
    expect(bodyOf<Endpoint>(made).responseDataTypes).toEqual([expect.objectContaining(answer)]);
    expect(endpointListResponseSchema.safeParse((await call('GET', base())).body).success).toBe(true);
    await call('PATCH', `${base()}/${id}`, { responseDataTypes: [] });
    await call('POST', `history/${projectId}/history/ENDPOINT/${id}/restore`, { version: 1 });
    expect(bodyOf<Endpoint>(await call('GET', `${base()}/${id}`)).responseDataTypes).toEqual([expect.objectContaining(answer)]);
    for (const wrong of [{ dataTypeId: 'NOPE', isPredefinedDataType: true }, { dataTypeId: 'STRING' }]) {
      expect(JSON.stringify((await call('PATCH', `${base()}/${id}`, { responseDataTypes: [{ ...wrong, httpStatusCode: 200 }] })).body)).toContain('ERR_DATA_TYPE_NOT_FOUND');
    }
  });

  it('keeps a response without a data type, such as 204', async () => {
    const made = await call('POST', base(), { name: 'Remove user', method: 'DELETE', path: '/users/:id', responseDataTypes: [{ httpStatusCode: 204 }] });
    expect(made.status).toBe(201);
    const endpoint = bodyOf<Endpoint>(made);
    expect(endpoint.responseDataTypes).toEqual([expect.objectContaining({ httpStatusCode: 204, isArray: false })]);
    // The studio checks what it reads: a null here would refuse the whole list.
    expect(endpointListResponseSchema.safeParse((await call('GET', base())).body).success).toBe(true);
    expect(bodyOf<Endpoint>(await call('GET', `${base()}/${endpoint.id}`)).responseDataTypes).toHaveLength(1);
  });

  it('updates fields, swaps the responses and clears a parameter type with null', async () => {
    const endpoint = bodyOf<Endpoint>(await call('POST', base(), { name: 'Edit', method: 'PUT', path: '/edit', bodyDatatypeId: userTypeId }));
    const changed = bodyOf<Endpoint>(await call('PATCH', `${base()}/${endpoint.id}`, { path: '/edit/:id', bodyDatatypeId: null, responseDataTypes: [{ dataTypeId: userTypeId, httpStatusCode: 200 }] }));
    expect(changed).toMatchObject({ name: 'Edit', path: '/edit/:id', bodyDatatypeId: null });
    expect(changed.responseDataTypes).toHaveLength(1);
    const cleared = bodyOf<Endpoint>(await call('PATCH', `${base()}/${endpoint.id}`, { responseDataTypes: [] }));
    expect(cleared.responseDataTypes).toHaveLength(0);
  });

  it('refuses a clash of method and path, a body on GET, a repeated status and a foreign type', async () => {
    await call('POST', base(), { name: 'One', method: 'GET', path: '/one' });
    expect((await call('POST', base(), { name: 'Two', method: 'GET', path: '/one' })).status).toBe(409);
    expect((await call('POST', base(), { name: 'Two', method: 'POST', path: '/one' })).status).toBe(201);
    expect((await call('POST', base(), { name: 'Bad', method: 'GET', path: '/bad', bodyDatatypeId: userTypeId })).body).toMatchObject({ details: [{ field: 'bodyDatatypeId', code: 'ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED' }] });
    const twice = await call('POST', base(), { name: 'Twice', method: 'GET', path: '/twice', responseDataTypes: [{ dataTypeId: userTypeId, httpStatusCode: 200 }, { dataTypeId: errorTypeId, httpStatusCode: 200 }] });
    expect(twice.body).toMatchObject({ details: [{ field: 'responseDataTypes.1.httpStatusCode', code: 'ERR_ENDPOINT_RESPONSE_STATUS_DUPLICATE' }] });
    expect((await call('POST', base(), { name: 'Foreign', method: 'GET', path: '/foreign', queryParamDatatypeId: 'not-mine' })).body).toEqual({ code: 'ERR_DATA_TYPE_NOT_FOUND' });
    expect((await call('POST', base(), { name: 'Slash', method: 'GET', path: 'nope' })).status).toBe(400);
    expect((await call('GET', `${base()}/missing`)).body).toEqual({ code: 'ERR_ENDPOINT_NOT_FOUND' });
    expect((await call('POST', `project/${slug}/services/missing/endpoints`, { name: 'x', path: '/x' })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
  });

  it('names the allowed characters when a name or path has others (benchmark: "list|books")', async () => {
    const name = await call('POST', base(), { name: 'list|books', method: 'GET', path: '/books' });
    expect(name.body).toMatchObject({ details: [{ field: 'name', code: 'ERR_INVALID_CHARACTERS', params: { reason: 'allowed: letters of any script, digits, emoji and _; after the first character also -, + and spaces' } }] });
    const path = await call('POST', base(), { name: 'Books', method: 'GET', path: '/books|all' });
    expect(path.body).toMatchObject({ details: [{ field: 'path', code: 'ERR_INVALID_CHARACTERS', params: { reason: 'allowed: a leading / then A-Z, a-z, digits and _ - . : { } / *' } }] });
  });

  it('reports can-delete, lineage and draft, and deletes with a history entry', async () => {
    const endpoint = bodyOf<Endpoint>(await call('POST', base(), { name: 'Gone', method: 'GET', path: '/gone', responseDataTypes: [{ dataTypeId: userTypeId, httpStatusCode: 200 }] }));
    const check = bodyOf<{ canDelete: boolean; kept: { type: string; items: { label: string }[] }[] }>(await call('GET', `${base()}/${endpoint.id}/can-delete`));
    expect(check.canDelete).toBe(true);
    expect(check.kept[0]).toMatchObject({ type: 'endpoint-response', items: [{ label: '200 User' }] });
    expect((await call('GET', `${base()}/${endpoint.id}/lineage`)).body).toEqual([]);
    expect((await call('DELETE', `${base()}/${endpoint.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${endpoint.id}`)).status).toBe(404);
    const feed = bodyOf<{ action: string }[]>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=ENDPOINT&entityId=${endpoint.id}`));
    expect(feed.map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
  });

  it('blocks the delete of an endpoint with connections, lists the flows that show it as its lineage and cuts it out on a cascade', async () => {
    const endpoint = bodyOf<Endpoint>(await call('POST', base(), { name: 'Drawn', method: 'GET', path: '/drawn', denyAll: true }));
    expect(endpoint).toMatchObject({ denyAll: true });
    const admin = bodyOf<{ id: string }>(await call('POST', `project/${slug}/actors`, { name: 'Ann' }));
    const flow = bodyOf<{ id: string }>(await call('POST', `project/${slug}/flows`, { name: 'Flow' }));
    await call('POST', `project/${slug}/connections`, { from: { type: 'actor', id: admin.id }, to: { type: 'endpoint', id: endpoint.id }, flowId: flow.id });
    const blocked = await call('DELETE', `${base()}/${endpoint.id}`);
    expect(blocked.status).toBe(409);
    expect((blocked.body as { code: string; params: { references: { type: string }[] } }).params.references.map((group) => group.type)).toEqual(['connection', 'flow']);
    const lineage = bodyOf<{ name: string; nodes: { ref: { label: string } }[] }[]>(await call('GET', `${base()}/${endpoint.id}/lineage`));
    expect(lineage.map((row) => row.name)).toEqual(['Flow']);
    expect(lineage[0]?.nodes.map((row) => row.ref.label).sort()).toEqual(['Ann', 'GET /drawn']);
    const check = bodyOf<{ planHash: string }>(await call('GET', `${base()}/${endpoint.id}/can-delete`));
    expect((await call('DELETE', `${base()}/${endpoint.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    const row = await getDb().flow.findFirstOrThrow({ where: { project_id: projectId, name: 'Flow' } });
    expect(row.nodes).toEqual({});
    expect(row.edges).toEqual({});
  });
});
