import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-services-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Service = { id: string; name: string; baseUrl: string | null; description: string | null };
type Feed = { entityType: string; action: string; version: number; description: string; diff: Record<string, unknown> | null }[];

let projectId = '';
let slug = '';

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Shop');
  projectId = project.id;
  slug = project.slug;
});

describe('service routes', () => {
  it('creates, reads, lists, updates and clears a service, by id or by slug', async () => {
    const made = await call('POST', `project/${slug}/services`, { name: 'orders', description: 'Order handling', baseUrl: '/api/orders' });
    expect(made.status).toBe(201);
    const service = bodyOf<Service>(made);
    expect(service).toMatchObject({ name: 'orders', baseUrl: '/api/orders', description: 'Order handling' });

    expect(bodyOf<Service>(await call('GET', `project/${projectId}/services/${service.id}`)).name).toBe('orders');
    expect(bodyOf<Service[]>(await call('GET', `project/${slug}/services`)).map((row) => row.name)).toContain('orders');

    const renamed = bodyOf<Service>(await call('PATCH', `project/${slug}/services/${service.id}`, { name: 'orders-api', baseUrl: null }));
    expect(renamed).toMatchObject({ name: 'orders-api', baseUrl: null, description: 'Order handling' });
  });

  it('refuses a taken name, a taken base URL, a bad body and an unknown service or project', async () => {
    await call('POST', `project/${slug}/services`, { name: 'billing', baseUrl: '/api/billing' });
    const same = await call('POST', `project/${slug}/services`, { name: 'billing' });
    expect(same.status).toBe(409);
    expect(same.body).toEqual({ details: [{ field: 'name', code: 'ERR_SERVICE_NAME_EXISTS' }] });
    const url = await call('POST', `project/${slug}/services`, { name: 'other', baseUrl: '/api/billing' });
    expect(url.body).toEqual({ details: [{ field: 'baseUrl', code: 'ERR_SERVICE_BASE_URL_EXISTS' }] });
    expect((await call('POST', `project/${slug}/services`, { name: '' })).status).toBe(400);
    expect((await call('POST', `project/${slug}/services`, { name: 'x', unknown: 1 })).status).toBe(400);
    expect((await call('GET', `project/${slug}/services/missing`)).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    expect((await call('GET', 'project/no-such-project/services')).body).toEqual({ code: 'ERR_PROJECT_NOT_FOUND' });
    expect((await call('PATCH', `project/${slug}/services/missing`, { name: 'x' })).status).toBe(404);
  });

  it('duplicates a service with its endpoints under a free copy name', async () => {
    const source = bodyOf<Service>(await call('POST', `project/${slug}/services`, { name: 'catalog', baseUrl: '/api/catalog' }));
    await call('POST', `project/${slug}/services/${source.id}/endpoints`, { name: 'List', method: 'GET', path: '/items' });
    const copy = bodyOf<Service>(await call('POST', `project/${slug}/services/${source.id}/duplicate`));
    const second = bodyOf<Service>(await call('POST', `project/${slug}/services/${source.id}/duplicate`));
    expect(copy.name).toBe('catalog-copy');
    expect(second.name).toBe('catalog-copy-2');
    expect(copy.baseUrl).toBe('/api/catalog-copy');
    expect(bodyOf<unknown[]>(await call('GET', `project/${slug}/services/${copy.id}/endpoints`))).toHaveLength(1);
  });

  it('blocks a delete while endpoints hang on the service, and cascades only on the plan it saw', async () => {
    const service = bodyOf<Service>(await call('POST', `project/${slug}/services`, { name: 'inventory' }));
    const endpoint = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${service.id}/endpoints`, { name: 'Stock', method: 'GET', path: '/stock' }));

    const check = bodyOf<{ canDelete: boolean; planHash: string; references: { type: string }[] }>(await call('GET', `project/${slug}/services/${service.id}/can-delete`));
    expect(check.canDelete).toBe(false);
    expect(check.references.map((group) => group.type)).toEqual(['endpoint']);

    const blocked = await call('DELETE', `project/${slug}/services/${service.id}`);
    expect(blocked.status).toBe(409);
    expect((blocked.body as { code: string }).code).toBe('ERR_SERVICE_IN_USE');
    expect((await call('DELETE', `project/${slug}/services/${service.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await call('DELETE', `project/${slug}/services/${service.id}`, {}, 'cascade=true&plan=stale')).status).toBe(409);

    expect((await call('DELETE', `project/${slug}/services/${service.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `project/${slug}/services/${service.id}`)).status).toBe(404);
    expect(await getDb().endpoint.findUnique({ where: { id: endpoint.id } })).toBeNull();
  });

  it('writes a history entry for each change, and none for a save that changed nothing', async () => {
    const service = bodyOf<Service>(await call('POST', `project/${slug}/services`, { name: 'audit' }));
    await call('PATCH', `project/${slug}/services/${service.id}`, { description: 'first' });
    await call('PATCH', `project/${slug}/services/${service.id}`, { description: 'first' });
    await call('DELETE', `project/${slug}/services/${service.id}`);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=SERVICE&entityId=${service.id}`));
    expect(feed.map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED', '3:DELETED']);
    expect(feed.find((entry) => entry.action === 'UPDATED')?.diff).toEqual({ description: { from: null, to: 'first' } });
    expect(feed.find((entry) => entry.action === 'DELETED')?.description).toBe('Deleted service "audit"');
  });

  it('gives a new service the variables flagged for future services', async () => {
    const now = new Date();
    const variable = await getDb().environmentVariables.create({ data: { id: crypto.randomUUID(), project_id: projectId, key: 'LOG_LEVEL', kind: 'plaintext', value: 'info', applies_to_future_services: true, created_at: now, updated_at: now } });
    const service = bodyOf<Service>(await call('POST', `project/${slug}/services`, { name: 'with-vars' }));
    const links = await getDb().variableServiceAssociation.findMany({ where: { service_id: service.id } });
    expect(links.map((link) => link.variable_id)).toEqual([variable.id]);
  });
});
