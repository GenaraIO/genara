import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-history-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Version = { version: number; action: string; state: Record<string, unknown> | null; revertedToVersion: number | null; actorId: string };
type Feed = { version: number; action: string; revertedToVersion: number | null; description: string; entityName: string }[];
type Restored = { entityType: string; entityId: string; restoredFromVersion: number; newVersion: number; state: Record<string, unknown> | null };

let projectId = '';
let slug = '';

const restore = (type: string, id: string, version: number) => call('POST', `history/${projectId}/history/${type}/${id}/restore`, { version });
const versions = async (type: string, id: string) => bodyOf<Version[]>(await call('GET', 'history/versions', {}, `projectId=${projectId}&entityType=${type}&entityId=${id}`));

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('History');
  projectId = project.id;
  slug = project.slug;
});

describe('history routes', () => {
  it('lists the versions of an entity newest first, reads one, and filters the feed', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'v-service' }));
    await call('PATCH', `project/${slug}/services/${service.id}`, { name: 'v-service-2' });
    const list = await versions('SERVICE', service.id);
    expect(list.map((row) => row.version)).toEqual([2, 1]);
    expect(list[1]).toMatchObject({ action: 'CREATED', actorId: 'local' });
    expect(list[0]?.state).toMatchObject({ name: 'v-service-2' });
    const one = bodyOf<Version>(await call('GET', 'history/version', {}, `projectId=${projectId}&entityType=SERVICE&entityId=${service.id}&version=1`));
    expect(one.state).toMatchObject({ name: 'v-service' });
    expect((await call('GET', 'history/version', {}, `projectId=${projectId}&entityType=SERVICE&entityId=${service.id}&version=9`)).status).toBe(404);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${slug}&entityId=${service.id}&actorId=local&limit=1`));
    expect(feed).toHaveLength(1);
    expect(feed[0]).toMatchObject({ version: 2, description: 'Updated service "v-service-2"' });
    expect((await call('GET', 'history/feed', {}, `projectId=${projectId}&limit=0`)).body).toMatchObject({ code: 'ERR_HISTORY_FEED_LIMIT_INVALID' });
    expect((await call('GET', 'history/feed', {}, 'projectId=nope')).status).toBe(404);
  });

  it('restores a service to an earlier version and records the revert', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'r-service', description: 'old' }));
    await call('PATCH', `project/${slug}/services/${service.id}`, { name: 'r-service-new', description: 'new' });
    const result = bodyOf<Restored>(await restore('SERVICE', service.id, 1));
    expect(result).toMatchObject({ entityType: 'SERVICE', restoredFromVersion: 1, newVersion: 3 });
    expect(bodyOf<{ name: string; description: string }>(await call('GET', `project/${slug}/services/${service.id}`))).toMatchObject({ name: 'r-service', description: 'old' });
    const [latest] = await versions('SERVICE', service.id);
    expect(latest).toMatchObject({ version: 3, action: 'REVERTED', revertedToVersion: 1 });
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${service.id}`));
    expect(feed.find((entry) => entry.action === 'REVERTED')?.description).toBe('Reverted service "r-service" to version 1');
    expect((await restore('SERVICE', service.id, 3)).body).toMatchObject({ code: 'ERR_HISTORY_RESTORE_TARGET_IS_CURRENT' });
    expect((await restore('SERVICE', service.id, 7)).body).toMatchObject({ code: 'ERR_HISTORY_VERSION_NOT_FOUND' });
    expect((await restore('SERVICE', service.id, 0)).status).toBe(400);
  });

  it('brings a deleted service back from its last version, and deletes again when the version has no state', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'phoenix', baseUrl: '/phoenix' }));
    await call('DELETE', `project/${slug}/services/${service.id}`);
    expect((await restore('SERVICE', service.id, 1)).status).toBe(200);
    expect(bodyOf<{ baseUrl: string }>(await call('GET', `project/${slug}/services/${service.id}`)).baseUrl).toBe('/phoenix');
    expect((await restore('SERVICE', service.id, 2)).status).toBe(200);
    expect((await call('GET', `project/${slug}/services/${service.id}`)).status).toBe(404);
  });

  it('refuses a name another service took meanwhile', async () => {
    const first = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'clash' }));
    await call('DELETE', `project/${slug}/services/${first.id}`);
    await call('POST', `project/${slug}/services`, { name: 'clash' });
    expect((await restore('SERVICE', first.id, 1)).status).toBe(409);
  });

  it('restores a data type with its fields, and an endpoint with its responses', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'host' }));
    const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Shape', fields: [{ name: 'a', type: 'string', isRequired: true, isArray: false }, { name: 'b', type: 'integer', isRequired: false, isArray: false }] }));
    await call('PATCH', `project/${slug}/data-types/${type.id}`, { fields: [{ name: 'a', type: 'string', isRequired: false, isArray: false }, { name: 'c', type: 'boolean', isRequired: false, isArray: false }] });
    expect((await restore('DATA_TYPE', type.id, 1)).status).toBe(200);
    const shape = bodyOf<{ fields: { name: string; isRequired: boolean }[] }>(await call('GET', `project/${slug}/data-types/${type.id}`));
    expect(shape.fields.map((row) => row.name).sort()).toEqual(['a', 'b']);
    expect(shape.fields.find((row) => row.name === 'a')?.isRequired).toBe(true);

    const endpointPath = `project/${slug}/services/${service.id}/endpoints`;
    const endpoint = bodyOf<{ id: string }>(await call('POST', endpointPath, { name: 'Get', method: 'GET', path: '/get', responseDataTypes: [{ dataTypeId: type.id, httpStatusCode: 200 }] }));
    await call('PATCH', `${endpointPath}/${endpoint.id}`, { name: 'Get2', path: '/get2', responseDataTypes: [] });
    expect((await restore('ENDPOINT', endpoint.id, 1)).status).toBe(200);
    expect(bodyOf<{ name: string; path: string; responseDataTypes: unknown[] }>(await call('GET', `${endpointPath}/${endpoint.id}`))).toMatchObject({ name: 'Get', path: '/get', responseDataTypes: [{ httpStatusCode: 200, dataTypeId: type.id }] });
  });

  it('drops a link to a type that is gone, and says plainly what it cannot restore', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'host-2' }));
    const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Short' }));
    const endpointPath = `project/${slug}/services/${service.id}/endpoints`;
    const endpoint = bodyOf<{ id: string }>(await call('POST', endpointPath, { name: 'Post', method: 'POST', path: '/p', bodyDatatypeId: type.id }));
    await call('PATCH', `${endpointPath}/${endpoint.id}`, { name: 'Post2' });
    await call('DELETE', `project/${slug}/data-types/${type.id}`, {}, `cascade=true&plan=${bodyOf<{ planHash: string }>(await call('GET', `project/${slug}/data-types/${type.id}/can-delete`)).planHash}`);
    expect((await restore('ENDPOINT', endpoint.id, 1)).status).toBe(200);
    expect(bodyOf<{ bodyDatatypeId: string | null }>(await call('GET', `${endpointPath}/${endpoint.id}`)).bodyDatatypeId).toBeNull();
    expect((await restore('PROJECT', projectId, 1)).body).toMatchObject({ code: 'ERR_PROJECT_RESTORE_UNSUPPORTED' });
    expect((await restore('WORKFLOW', 'x', 1)).status).toBe(404);
    expect((await call('POST', `history/nope/history/SERVICE/x/restore`, { version: 1 })).status).toBe(404);
  });
});
