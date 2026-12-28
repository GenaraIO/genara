import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, readSlug } = await import('./api-call');
const { getDb } = await import('../../src/db');

beforeAll(async () => {
  await prepareData();
});

describe('project routes', () => {
  it('creates, lists, resolves, renames and finds a project by slug', async () => {
    const made = await call('POST', 'project', { name: 'My Shop', description: 'demo' });
    expect(made.status).toBe(201);
    const project = made.body as { id: string };
    expect(await readSlug(project.id)).toBe('my-shop');

    const list = (await call('GET', 'project')).body as { data: { id: string }[]; total: number };
    expect(list.total).toBe(1);
    expect(list.data[0]!.id).toBe(project.id);
    // The slug is no part of the project service: project-local names it.
    for (const answer of [made.body, list.data[0]!, (await call('GET', `project/${project.id}`)).body]) expect(answer).not.toHaveProperty('slug');
    expect((await call('GET', 'project-local/slugs')).body).toEqual([{ projectId: project.id, slug: 'my-shop' }]);

    expect((await call('GET', 'project-local/by-slug/my-shop')).body).toEqual({ projectId: project.id, slug: 'my-shop' });
    expect((await call('GET', 'project-local/by-slug/none')).status).toBe(404);
    expect(((await call('GET', `project/${project.id}`)).body as { name: string }).name).toBe('My Shop');

    expect(await call('PATCH', `project/${project.id}`, { name: 'Shop' })).toMatchObject({ status: 200, body: { name: 'Shop' } });
    expect(await readSlug(project.id)).toBe('my-shop');
    expect(await call('PUT', `project-local/${project.id}/slug`, { slug: 'shop' })).toMatchObject({ status: 200, body: { projectId: project.id, slug: 'shop' } });
  });

  it('says in the list how many services and endpoints each project has', async () => {
    const { id } = (await call('POST', 'project', { name: 'Counted' })).body as { id: string };
    const service = (await call('POST', `project/${id}/services`, { name: 'api' })).body as { id: string };
    await call('POST', `project/${id}/services`, { name: 'web' });
    await call('POST', `project/${id}/services/${service.id}/endpoints`, { name: 'getOrders', method: 'GET', path: '/orders' });
    await call('POST', 'project', { name: 'Bare' });

    const { data } = (await call('GET', 'project')).body as { data: { name: string; serviceCount: number; endpointCount: number }[] };
    const counts = (name: string) => data.filter((project) => project.name === name).map((project) => [project.serviceCount, project.endpointCount]);
    expect(counts('Counted')).toEqual([[2, 1]]);
    expect(counts('Bare')).toEqual([[0, 0]]);
  });

  it('searches, sorts, filters by plugin and pages the list, and names the plugins to filter by', async () => {
    const make = async (name: string) => ((await call('POST', 'project', { name })).body as { id: string }).id;
    const zebra = await make('List zebra');
    const apple = await make('LIST Apple');
    await make('list Öl');
    await call('POST', `project/${zebra}/services`, { name: 'api' });
    const now = new Date();
    const install = (id: string, project_id: string, plugin_id: string) => getDb().pluginInstallation.create({ data: { id, project_id, plugin_id, version: '1.0.0', config: {}, created_at: now, updated_at: now } });
    await install('p1', apple, 'genara/nestjs');

    const list = async (query: string) => (await call('GET', 'project', {}, query)).body as { data: { name: string; pluginIds: string[] }[]; total: number; facets: { pluginIds: string[] } };
    const names = async (query: string) => (await list(query)).data.map((project) => project.name);
    expect(await names('search=list&sort=name')).toEqual(['LIST Apple', 'list Öl', 'List zebra']);
    expect(await names('search=ÖL')).toEqual(['list Öl']);
    expect(await names('search=list&sort=services')).toEqual(['List zebra', 'LIST Apple', 'list Öl']);
    expect(await names('search=list&sort=name&limit=2&page=2')).toEqual(['List zebra']);
    expect((await list('search=list&limit=2')).total).toBe(3);
    expect(await names('plugins=genara/nestjs,genara/fastapi')).toEqual(['LIST Apple']);
    // A pin of the platform names the namespace by its id.
    await install('p3', zebra, '027bd348-7ed2-4d31-8ab2-e85d5cf965a9/nestjs');
    expect(await names('plugins=genara/nestjs&sort=name')).toEqual(['LIST Apple', 'List zebra']);
    expect((await list('search=apple')).data[0]!.pluginIds).toEqual(['genara/nestjs']);
    expect((await list('search=zebra')).facets.pluginIds).toEqual(['027bd348-7ed2-4d31-8ab2-e85d5cf965a9/nestjs', 'genara/nestjs']);
  });

  it('keeps the tags of a project, each once and lowercase, and filters the list by them', async () => {
    const make = async (name: string) => ((await call('POST', 'project', { name })).body as { id: string }).id;
    const billing = await make('Tagged billing');
    const web = await make('Tagged web');
    const tag = (id: string, tags: unknown) => call('PATCH', `project/${id}`, { tags });
    expect(((await tag(billing, ['Payments', 'payments', 'core'])).body as { tags: string[] }).tags).toEqual(['core', 'payments']);
    await tag(web, ['core']);
    // Another change leaves them alone.
    await call('PATCH', `project/${web}`, { description: 'the page' });
    expect(((await call('GET', `project/${web}`)).body as { tags: string[] }).tags).toEqual(['core']);

    const list = async (query: string) => (await call('GET', 'project', {}, query)).body as { data: { name: string }[]; facets: { tags: string[] } };
    expect((await list('tags=payments')).data.map((project) => project.name)).toEqual(['Tagged billing']);
    expect((await list('tags=payments,core&sort=name')).data.map((project) => project.name)).toEqual(['Tagged billing', 'Tagged web']);
    expect((await list('tags=none')).data).toEqual([]);
    expect((await list('search=none')).facets.tags).toEqual(['core', 'payments']);

    const refusal = async (tags: unknown) => JSON.stringify((await tag(web, tags)).body);
    expect(await refusal(['not a tag'])).toContain('ERR_CLIENT_PROJECT_TAG_INVALID');
    expect(await refusal(['x'.repeat(31)])).toContain('ERR_TAG_TOO_LONG');
    expect(await refusal(Array.from({ length: 11 }, (_, i) => `t${i}`))).toContain('ERR_MAX_TAGS_EXCEEDED');
    expect(((await tag(web, [])).body as { tags: string[] }).tags).toEqual([]);
  });

  it('finds a project by a name only it has, case ignored, never by a name two share', async () => {
    const own = (await call('POST', 'project', { name: 'Name Lookup' })).body as { id: string };
    expect(((await call('GET', 'project/name lookup')).body as { id: string }).id).toBe(own.id);
    for (const slug of ['twin-a', 'twin-b']) await call('PUT', `project-local/${(await createTestProject('Twin')).id}/slug`, { slug });
    expect((await call('GET', 'project/twin')).status).toBe(404);
    expect(await readSlug('twin-b')).toBe('twin-b');
    expect((await call('GET', 'project/twin-b')).status).toBe(200);
  });

  it('refuses an empty name, a taken slug and a bad slug', async () => {
    expect((await call('POST', 'project', { name: ' ' })).status).toBe(400);
    const other = (await call('POST', 'project', { name: 'Other' })).body as { id: string };
    expect(await call('POST', 'project', { name: 'Third', slug: 'third' })).toMatchObject({ status: 400, body: { details: [{ field: 'slug' }] } });
    expect((await call('PUT', `project-local/${other.id}/slug`, { slug: 'shop' })).status).toBe(409);
    expect((await call('PUT', `project-local/${other.id}/slug`, { slug: 'Not Valid!' })).status).toBe(400);
    expect((await call('PUT', `project-local/${other.id}/slug`, { slug: 'other-2' })).status).toBe(200);
  });

  it('refuses a field a change does not take, the slug among them: it has a route of its own', async () => {
    const { id } = (await call('POST', 'project', { name: 'Strict' })).body as { id: string };
    expect(await call('PATCH', `project/${id}`, { name: 'Changed', nope: 1 })).toMatchObject({ status: 400, body: { code: 'ERR_VALIDATION', details: [{ field: 'nope' }] } });
    expect((await call('PATCH', `project/${id}`, { slug: 'other' })).status).toBe(400);
    expect((await call('GET', `project/${id}`)).body).toMatchObject({ name: 'Strict' });
    expect(await readSlug(id)).toBe('strict');
  });

  it('trashes a project, frees its slug, restores it under a free slug and purges it', async () => {
    const project = (await call('POST', 'project', { name: 'Gone' })).body as { id: string };
    expect((await call('DELETE', `project/${project.id}`)).status).toBe(200);
    expect((await call('GET', `project/${project.id}`)).status).toBe(404);
    expect(((await call('GET', 'project/trash')).body as { id: string }[]).map((entry) => entry.id)).toContain(project.id);
    expect((await call('GET', 'project-local/slugs')).body).toContainEqual({ projectId: project.id, slug: 'gone' });

    await call('POST', 'project', { name: 'Gone' });
    expect((await call('POST', `project/${project.id}/restore`)).status).toBe(200);
    expect(await readSlug(project.id)).toBe('gone-2');
    for (const [method, area] of [['POST', 'restore'], ['DELETE', 'purge']] as const)
      expect(await call(method, `project/${project.id}/${area}`)).toMatchObject({ status: 400, body: { code: 'ERR_PROJECT_NOT_DELETED' } });

    await call('DELETE', `project/${project.id}`);
    expect(await call('DELETE', `project/${project.id}/purge`)).toMatchObject({ status: 200, body: { success: true, purged: true } });
    expect((await call('DELETE', `project/${project.id}/purge`)).status).toBe(404);
  });

  it('lists the predefined types and says plainly what no module answers yet', async () => {
    const types = (await call('GET', 'project/predefined-data-types')).body as { name: string }[];
    expect(types.map((entry) => entry.name)).toContain('STRING');
    expect(Object.keys(types[0]!).sort()).toEqual(['createdAt', 'description', 'label', 'name', 'programmingLanguage', 'sortOrder', 'updatedAt']);
    expect((await call('GET', 'history/other')).status).toBe(501);
    expect((await call('GET', 'project/some-slug/unknown-area')).status).toBe(501);
    expect((await call('PUT', 'project')).status).toBe(501);
  });
});
