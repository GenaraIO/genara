import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-external-tools-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Tool = { id: string; name: string; description: string | null; access: unknown[] };
type Feed = { action: string; version: number }[];

let projectId = '';
let slug = '';

const base = () => `project/${slug}/external-tools`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Tools');
  projectId = project.id;
  slug = project.slug;
});

describe('external tool routes', () => {
  it('creates, lists, reads, updates and deletes a tool', async () => {
    const made = await call('POST', base(), { name: 'gitlab', description: 'Source hosting' });
    expect(made.status).toBe(201);
    const tool = bodyOf<Tool>(made);
    expect(tool).toMatchObject({ name: 'gitlab', description: 'Source hosting', access: [] });
    expect(bodyOf<Tool[]>(await call('GET', base())).map((row) => row.name)).toEqual(['gitlab']);
    expect(bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).id).toBe(tool.id);

    const changed = bodyOf<Tool>(await call('PATCH', `${base()}/${tool.id}`, { name: 'gitlab-ce', description: null }));
    expect(changed).toMatchObject({ name: 'gitlab-ce', description: null });
    const deleted = await call('DELETE', `${base()}/${tool.id}`);
    expect(deleted.status).toBe(200);
    expect(bodyOf<Tool>(deleted).name).toBe('gitlab-ce');
    expect((await call('GET', `${base()}/${tool.id}`)).body).toEqual({ code: 'ERR_EXTERNAL_TOOL_NOT_FOUND' });
  });

  it('refuses a bad name, a name a tool or a service already has, and an unknown tool', async () => {
    await call('POST', `project/${slug}/services`, { name: 'orders' });
    await call('POST', base(), { name: 'grafana' });
    expect((await call('POST', base(), { name: 'grafana' })).body).toMatchObject({ code: 'ERR_EXTERNAL_TOOL_NAME_TAKEN', details: [{ field: 'name', code: 'ERR_EXTERNAL_TOOL_NAME_TAKEN' }] });
    expect((await call('POST', base(), { name: 'orders' })).status).toBe(409);
    for (const name of ['A', 'Upper', '1abc', 'trailing-', 'has space', 'x']) {
      expect((await call('POST', base(), { name })).body).toMatchObject({ details: [{ field: 'name', code: 'ERR_EXTERNAL_TOOL_NAME_INVALID' }] });
    }
    expect((await call('POST', base(), { name: 'strict', extra: 1 })).status).toBe(400);
    const other = bodyOf<Tool>(await call('POST', base(), { name: 'vault' }));
    expect((await call('PATCH', `${base()}/${other.id}`, { name: 'grafana' })).status).toBe(409);
    expect((await call('PATCH', `${base()}/${other.id}`, { name: 'vault' })).status).toBe(200);
    expect((await call('PATCH', `${base()}/missing`, { name: 'zzz' })).status).toBe(404);
    expect((await call('DELETE', `${base()}/missing`)).status).toBe(404);
  });

  it('blocks a delete while a plugin is installed on the tool or a workflow draws it', async () => {
    const tool = bodyOf<Tool>(await call('POST', base(), { name: 'runner' }));
    const now = new Date();
    const install = await getDb().pluginInstallation.create({
      data: { id: crypto.randomUUID(), project_id: projectId, plugin_id: 'io.example.plugin', config: {}, service_ids: [], cron_job_ids: [], database_ids: [], tool_ids: [tool.id], created_at: now, updated_at: now },
    });
    const check = bodyOf<{ canDelete: boolean; references: { type: string; items: { label: string }[] }[] }>(await call('GET', `${base()}/${tool.id}/can-delete`));
    expect(check.canDelete).toBe(false);
    expect(check.references).toMatchObject([{ type: 'plugin', items: [{ label: 'io.example.plugin' }] }]);
    const blocked = await call('DELETE', `${base()}/${tool.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: 'ERR_EXTERNAL_TOOL_IN_USE' });

    await getDb().pluginInstallation.delete({ where: { id: install.id } });
    await getDb().workflow.create({
      data: { id: crypto.randomUUID(), project_id: projectId, name: 'flow', description: '', elements: { e1: { type: 'externalTool', toolId: tool.id } }, connectors: {}, created_at: now, updated_at: now },
    });
    const drawn = await call('DELETE', `${base()}/${tool.id}`);
    expect(drawn.status).toBe(409);
    expect((drawn.body as { params: { workflows: string } }).params.workflows).toBe('flow');
    await getDb().workflow.deleteMany({ where: { project_id: projectId } });
    expect((await call('DELETE', `${base()}/${tool.id}`)).status).toBe(200);
  });

  it('writes history for each change and restores a tool, also one that was deleted', async () => {
    const tool = bodyOf<Tool>(await call('POST', base(), { name: 'audited', description: 'one' }));
    await call('PATCH', `${base()}/${tool.id}`, { description: 'two' });
    await call('PATCH', `${base()}/${tool.id}`, { description: 'two' });
    const restore = (version: number) => call('POST', `history/${projectId}/history/EXTERNAL_TOOL/${tool.id}/restore`, { version });
    expect((await restore(1)).status).toBe(200);
    expect(bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).description).toBe('one');
    await call('DELETE', `${base()}/${tool.id}`);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=EXTERNAL_TOOL&entityId=${tool.id}`));
    expect(feed.map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED', '3:REVERTED', '4:DELETED']);
    expect((await restore(2)).status).toBe(200);
    expect(bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).description).toBe('two');
    await call('PATCH', `${base()}/${tool.id}`, { name: 'moved' });
    await call('POST', base(), { name: 'audited' });
    expect((await restore(1)).body).toMatchObject({ code: 'ERR_EXTERNAL_TOOL_NAME_TAKEN' });
  });

  it('links a service to a tool as a workflow arrow, lists it as access, and takes it away again', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'caller' }));
    await call('POST', `project/${slug}/services/${service.id}/endpoints`, { name: 'Ping', method: 'GET', path: '/ping' });
    const tool = bodyOf<Tool>(await call('POST', base(), { name: 'registry' }));

    const linked = await call('POST', `${base()}/${tool.id}/links`, { serviceId: service.id });
    expect(linked.status).toBe(201);
    const { workflowId } = bodyOf<{ workflowId: string }>(linked);
    expect((await call('POST', `${base()}/${tool.id}/links`, { serviceId: service.id, endpointKey: 'push' })).status).toBe(201);
    const access = bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).access;
    expect(access).toEqual([
      { actorType: 'SERVICE', actorRef: service.id, endpointKey: null, workflows: [{ id: workflowId, name: 'Accesses of caller' }] },
      { actorType: 'SERVICE', actorRef: service.id, endpointKey: 'push', workflows: [{ id: workflowId, name: 'Accesses of caller' }] },
    ]);
    expect(bodyOf<Tool[]>(await call('GET', base())).find((row) => row.id === tool.id)?.access).toHaveLength(2);

    expect((await call('DELETE', `${base()}/${tool.id}`)).status).toBe(409);
    expect((await call('DELETE', `${base()}/${tool.id}/links/${service.id}`, {}, 'endpointKey=push')).status).toBe(204);
    expect(bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).access).toHaveLength(1);
    expect((await call('DELETE', `${base()}/${tool.id}/links/${service.id}`)).status).toBe(204);
    expect(bodyOf<Tool>(await call('GET', `${base()}/${tool.id}`)).access).toEqual([]);
    expect((await call('DELETE', `${base()}/${tool.id}`)).status).toBe(200);
  });

  it('refuses a link to an unknown tool or service, a service without a way to call, and a bad key', async () => {
    const tool = bodyOf<Tool>(await call('POST', base(), { name: 'strict-tool' }));
    const bare = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'bare' }));
    expect((await call('POST', `${base()}/missing/links`, { serviceId: bare.id })).status).toBe(404);
    expect((await call('POST', `${base()}/${tool.id}/links`, { serviceId: 'missing' })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    expect((await call('POST', `${base()}/${tool.id}/links`, { serviceId: bare.id })).body).toMatchObject({ code: 'ERR_SERVICE_HAS_NO_ENDPOINT' });
    expect((await call('POST', `${base()}/${tool.id}/links`, { serviceId: bare.id, endpointKey: '../x' })).status).toBe(400);
    expect((await call('DELETE', `${base()}/${tool.id}/links/missing`)).status).toBe(404);
  });

  it('names the other workflows when an arrow is withdrawn but the access still stands', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'second-caller' }));
    const endpoint = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${service.id}/endpoints`, { name: 'Ping', method: 'GET', path: '/ping' }));
    const tool = bodyOf<Tool>(await call('POST', base(), { name: 'shared-tool' }));
    await call('POST', `${base()}/${tool.id}/links`, { serviceId: service.id });
    const now = new Date();
    await getDb().workflow.create({
      data: {
        id: crypto.randomUUID(), project_id: projectId, name: 'by hand', description: '', created_at: now, updated_at: now,
        elements: { a: { type: 'endpoint', endpointId: endpoint.id }, b: { type: 'externalTool', toolId: tool.id } },
        connectors: { c: { originId: 'a', destinationId: 'b' } },
      },
    });
    const withdrawn = await call('DELETE', `${base()}/${tool.id}/links/${service.id}`);
    expect(withdrawn.status).toBe(409);
    expect(withdrawn.body).toMatchObject({ code: 'ERR_ACCESS_DRAWN_IN_WORKFLOWS', params: { workflows: 'by hand' } });
  });
});
