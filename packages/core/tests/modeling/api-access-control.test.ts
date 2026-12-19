import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-access-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Entry = { id: string; endpointId: string; actorType: string; actorRef: string; allowed: boolean; description: string; workflows: { id: string; name: string }[] };
type Matrix = { endpoints: { id: string; serviceId: string }[]; actors: { type: string; ref: string; label: string }[]; entries: Entry[] };
type Canvas = { elements: Record<string, Record<string, unknown>>; connectors: Record<string, Record<string, unknown>>; version: number };

let slug = '';
let projectId = '';
let callerId = '';
let targetId = '';
let emptyServiceId = '';
let endpointA = '';
let endpointB = '';
let callerEndpoint = '';

const base = () => `project/${slug}/access-control`;
const put = (path: string, body: Record<string, unknown>) => call('PUT', `${base()}/${path}`, body);
const readMatrix = async () => bodyOf<Matrix>(await call('GET', `${base()}/matrix`));
const entriesOf = async (endpointId: string) => (await readMatrix()).entries.filter((entry) => entry.endpointId === endpointId);
const listWorkflows = async () => bodyOf<{ id: string; name: string }[]>(await call('GET', `project/${slug}/workflows`));

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Access');
  slug = project.slug;
  projectId = project.id;
  const service = async (name: string) => bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name })).id;
  callerId = await service('web');
  targetId = await service('api');
  emptyServiceId = await service('empty');
  const endpoint = async (serviceId: string, path: string) => bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${serviceId}/endpoints`, { name: `get-${path.slice(1)}`, method: 'GET', path })).id;
  callerEndpoint = await endpoint(callerId, '/home');
  endpointA = await endpoint(targetId, '/a');
  endpointB = await endpoint(targetId, '/b');
});

describe('access control routes', () => {
  it('lists every endpoint and the actors the matrix offers, with no entry yet', async () => {
    const matrix = await readMatrix();
    expect(matrix.endpoints.map((endpoint) => endpoint.id)).toEqual([callerEndpoint, endpointA, endpointB]);
    expect(matrix.actors.filter((actor) => actor.type === 'SERVICE').map((actor) => actor.label)).toEqual(['web', 'api', 'empty']);
    expect(matrix.actors.map((actor) => `${actor.type}:${actor.ref}`)).toEqual(expect.arrayContaining(['NAMED_ACTOR:World', 'AUTHENTICATED:*']));
    expect(matrix.entries).toEqual([]);
  });

  it('draws an arrow into "Accesses of web" when a service is allowed, and derives the entry from it', async () => {
    const saved = await put('entries', { endpointId: endpointA, actorType: 'SERVICE', actorRef: callerId, allowed: true });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ id: `${endpointA}~SERVICE~${callerId}`, allowed: true });
    const flow = (await listWorkflows()).find((row) => row.name === 'Accesses of web');
    expect(flow).toBeDefined();
    const entry = (await entriesOf(endpointA))[0]!;
    expect(entry).toMatchObject({ actorType: 'SERVICE', actorRef: callerId, allowed: true, workflows: [{ id: flow!.id, name: 'Accesses of web' }] });
    expect(entry.description).toBe('Drawn in Accesses of web');
    const canvas = bodyOf<Canvas>(await call('GET', `project/${slug}/workflows/${flow!.id}/canvas`));
    expect(Object.values(canvas.elements).map((element) => element.type).sort()).toEqual(['endpoint', 'endpoint']);
    expect(Object.values(canvas.connectors)).toHaveLength(1);
    await put('entries', { endpointId: endpointA, actorType: 'SERVICE', actorRef: callerId, allowed: true });
    expect(Object.keys(bodyOf<Canvas>(await call('GET', `project/${slug}/workflows/${flow!.id}/canvas`)).connectors)).toHaveLength(1);
  });

  it('bulk-allows an actor on many endpoints and reads them back with filters and paging', async () => {
    const done = await put('entries/bulk', { endpointIds: [endpointA, endpointB], actorType: 'NAMED_ACTOR', actorRef: 'World', allowed: true });
    expect(done.body).toEqual({ updated: 2 });
    const page = bodyOf<{ total: number; items: { actorLabel: string; endpoint: { path: string; serviceName: string } }[] }>(await call('GET', `${base()}/entries`, {}, 'actorType=NAMED_ACTOR&limit=1&offset=1'));
    expect(page.total).toBe(2);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ actorLabel: 'World', endpoint: { path: '/b', serviceName: 'api' } });
    const byService = bodyOf<{ total: number }>(await call('GET', `${base()}/entries`, {}, `serviceId=${targetId}&path=/a`));
    expect(byService.total).toBe(2);
    expect(bodyOf<{ total: number }>(await call('GET', `${base()}/entries`, {}, 'method=POST')).total).toBe(0);
    expect((await call('GET', `${base()}/entries`, {}, 'path=%24%24')).status).toBe(400);
    expect((await readMatrix()).actors.some((actor) => actor.ref === 'World')).toBe(true);
  });

  it('refuses an unknown actor, endpoint and service, a bad role, a description on a role and a service without an endpoint', async () => {
    expect((await put('entries', { endpointId: endpointA, actorType: 'NAMED_ACTOR', actorRef: 'Nobody', allowed: true })).body).toMatchObject({ code: 'ERR_ACCESS_ACTOR_INVALID' });
    expect((await put('entries', { endpointId: 'missing', actorType: 'SERVICE', actorRef: callerId, allowed: true })).body).toEqual({ code: 'ERR_ENDPOINT_NOT_FOUND' });
    expect((await put('entries', { endpointId: endpointA, actorType: 'SERVICE', actorRef: 'missing', allowed: true })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    const role = await put('entries', { endpointId: endpointA, actorType: 'ROLE', actorRef: 'bad role', allowed: true });
    expect(role.body).toMatchObject({ details: [{ field: 'actorRef', code: 'ERR_ACCESS_ROLE_INVALID' }] });
    expect((await put('entries', { endpointId: endpointA, actorType: 'ROLE', actorRef: 'admin', allowed: true, description: 'why' })).body).toMatchObject({ details: [{ field: 'description' }] });
    expect((await put('entries', { endpointId: endpointA, actorType: 'AUTHENTICATED', actorRef: 'x', allowed: true })).status).toBe(400);
    const none = await put('entries', { endpointId: endpointA, actorType: 'SERVICE', actorRef: emptyServiceId, allowed: true });
    expect(none.status).toBe(422);
    expect(none.body).toMatchObject({ code: 'ERR_SERVICE_HAS_NO_ENDPOINT' });
    expect((await put('entries/bulk', { endpointIds: [endpointA, 'missing'], actorType: 'ROLE', actorRef: 'admin', allowed: true })).status).toBe(404);
    expect((await listWorkflows()).some((row) => row.name === 'Accesses of empty')).toBe(false);
  });

  it('stores roles and the authenticated marker on the endpoint and removes them again', async () => {
    await put('entries', { endpointId: endpointB, actorType: 'ROLE', actorRef: 'admin', allowed: true });
    await put('entries', { endpointId: endpointB, actorType: 'ROLE', actorRef: 'admin', allowed: true });
    await put('entries', { endpointId: endpointB, actorType: 'AUTHENTICATED', actorRef: '*', allowed: true });
    const entries = await entriesOf(endpointB);
    expect(entries.filter((entry) => entry.actorType === 'ROLE')).toEqual([expect.objectContaining({ actorRef: 'admin', allowed: true })]);
    expect(entries.find((entry) => entry.actorType === 'AUTHENTICATED')).toMatchObject({ allowed: true, id: `${endpointB}~AUTHENTICATED~*` });
    expect((await readMatrix()).actors.some((actor) => actor.type === 'ROLE' && actor.ref === 'admin')).toBe(true);
    expect((await call('DELETE', `${base()}/entries/${endpointB}~ROLE~admin`)).body).toEqual({ success: true });
    await put('entries', { endpointId: endpointB, actorType: 'AUTHENTICATED', actorRef: '*', allowed: false });
    expect((await entriesOf(endpointB)).map((entry) => entry.actorType)).toEqual(['NAMED_ACTOR']);
    expect((await call('DELETE', `${base()}/entries/${endpointB}~ROLE~admin`)).body).toEqual({ code: 'ERR_ACCESS_ENTRY_NOT_FOUND' });
  });

  it('refuses a ROLE beyond the limit per endpoint', async () => {
    const full = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${targetId}/endpoints`, { name: 'full', method: 'GET', path: '/full' }));
    for (let index = 0; index < 50; index += 1) await put('entries', { endpointId: full.id, actorType: 'ROLE', actorRef: `role-${index}`, allowed: true });
    expect((await put('entries', { endpointId: full.id, actorType: 'ROLE', actorRef: 'one-more', allowed: true })).body).toMatchObject({ code: 'ERR_ACCESS_ROLE_LIMIT' });
  });

  it('withdraws a drawn access by removing the arrow, and refuses while another workflow still draws it', async () => {
    expect((await call('DELETE', `${base()}/entries/${endpointA}~SERVICE~${callerId}`)).body).toEqual({ success: true });
    expect((await entriesOf(endpointA)).some((entry) => entry.actorType === 'SERVICE')).toBe(false);
    const flow = (await listWorkflows()).find((row) => row.name === 'Accesses of web')!;
    // The origin element stays; only the unused target goes with the arrow.
    expect(Object.keys(bodyOf<Canvas>(await call('GET', `project/${slug}/workflows/${flow.id}/canvas`)).elements)).toHaveLength(1);

    await put('entries', { endpointId: endpointA, actorType: 'SERVICE', actorRef: callerId, allowed: true });
    const own = bodyOf<Canvas>(await call('GET', `project/${slug}/workflows/${flow.id}/canvas`));
    const callerElement = Object.entries(own.elements).find(([, element]) => element.type === 'endpoint' && element.endpointId === callerEndpoint)![0];
    const manual = bodyOf<{ id: string }>(await call('POST', `project/${slug}/workflows`, { name: 'Manual', description: '' }));
    await call('PUT', `project/${slug}/workflows/${manual.id}/canvas`, {
      elements: { x: { type: 'endpoint', endpointId: callerEndpoint }, y: { type: 'endpoint', endpointId: endpointA } },
      connectors: { z: { originId: 'x', destinationId: 'y' } },
    });
    expect(callerElement).toBeDefined();
    const blocked = await call('DELETE', `${base()}/entries/${endpointA}~SERVICE~${callerId}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: 'ERR_ACCESS_DRAWN_IN_WORKFLOWS', params: { workflows: 'Manual' } });
    expect((await entriesOf(endpointA)).find((entry) => entry.actorType === 'SERVICE')?.workflows.map((row) => row.name)).toEqual(['Manual']);
  });

  it('records the auto workflow in the history', async () => {
    const flow = (await listWorkflows()).find((row) => row.name === 'Accesses of web')!;
    const feed = bodyOf<{ action: string }[]>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${flow.id}`));
    expect(feed[0]).toBeDefined();
    expect(feed.map((entry) => entry.action)).toContain('CREATED');
    expect(feed.filter((entry) => entry.action === 'UPDATED').length).toBeGreaterThanOrEqual(3);
  });
});
