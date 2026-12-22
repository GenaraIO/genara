import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as Y from 'yjs';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-workflows-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Element = { id: string; type: string; label: string; refId?: string; missing?: boolean; detail?: string };
type Workflow = { id: string; name: string; description: string; elements: Element[]; connectors: { id: string; originId: string; destinationId: string; access?: string }[] };
type Canvas = { elements: Record<string, Record<string, unknown>>; connectors: Record<string, Record<string, unknown>>; version: number };
type Feed = { action: string; version: number; diff: unknown }[];
type Check = { canDelete: boolean; planHash: string; references: { type: string; items: { label: string }[] }[] };

let projectId = '';
let slug = '';
let serviceId = '';
let otherServiceId = '';
let endpointId = '';
let otherEndpointId = '';
let processId = '';
let otherProcessId = '';
let eventId = '';
let jobId = '';

const base = () => `project/${slug}/workflows`;
const restore = (id: string, version: number) => call('POST', `history/${projectId}/history/WORKFLOW/${id}/restore`, { version });
const feedOf = async (id: string) => bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${id}`));
const readCanvas = async (id: string) => bodyOf<Canvas>(await call('GET', `${base()}/${id}/canvas`));
const createFlow = async (name: string) => bodyOf<Workflow>(await call('POST', base(), { name, description: '' }));

// A canvas drawing an actor, an endpoint, a process and an event, with arrows between them.
const buildCanvas = (version?: number) => ({
  elements: {
    a: { type: 'actor', name: 'Ann', position: { x: 0, y: 0 } },
    e: { type: 'endpoint', endpointId, position: { x: 100, y: 0 } },
    p: { type: 'process', processId, position: { x: 200, y: 0 } },
    v: { type: 'event', eventId, eventType: 'start', position: { x: 300, y: 0 } },
    j: { type: 'cronJob', cronJobId: jobId, position: { x: 400, y: 0 } },
  },
  connectors: { c1: { originId: 'a', destinationId: 'e' }, c2: { originId: 'e', destinationId: 'p' }, c3: { originId: 'v', destinationId: 'p' }, c4: { originId: 'j', destinationId: 'p' } },
  ...(version === undefined ? {} : { version }),
});

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Flows');
  projectId = project.id;
  slug = project.slug;
  const service = (name: string) => call('POST', `project/${slug}/services`, { name }).then((response) => bodyOf<{ id: string }>(response).id);
  serviceId = await service('orders');
  otherServiceId = await service('billing');
  const endpoint = (service: string, path: string) => call('POST', `project/${slug}/services/${service}/endpoints`, { name: `get-${path.slice(1)}`, method: 'GET', path }).then((response) => bodyOf<{ id: string }>(response).id);
  endpointId = await endpoint(serviceId, '/orders');
  otherEndpointId = await endpoint(otherServiceId, '/invoices');
  const process = (service: string, name: string) => call('POST', `project/${slug}/services/${service}/processes`, { name, description: '' }).then((response) => bodyOf<{ id: string }>(response).id);
  processId = await process(serviceId, 'Reserve');
  otherProcessId = await process(otherServiceId, 'Charge');
  const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Payload' }));
  eventId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/events`, { name: 'OrderPlaced', payloadDataTypeId: type.id })).id;
  jobId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/cron-jobs`, { name: 'nightly', schedule: '0 1 * * *', timezone: 'UTC' })).id;
});

describe('workflow routes', () => {
  it('creates, reads, lists, renames and deletes a workflow, with history for each change', async () => {
    const made = await call('POST', base(), { name: 'Checkout', description: 'Pays' });
    expect(made.status).toBe(201);
    const flow = bodyOf<Workflow>(made);
    expect(flow).toMatchObject({ name: 'Checkout', description: 'Pays', elements: [], connectors: [] });
    expect(bodyOf<Workflow>(await call('GET', `${base()}/${flow.id}`)).name).toBe('Checkout');
    expect(bodyOf<Workflow[]>(await call('GET', base())).map((row) => row.id)).toContain(flow.id);
    expect(bodyOf<Workflow>(await call('PATCH', `${base()}/${flow.id}`, { name: 'Checkout 2' })).name).toBe('Checkout 2');
    expect((await call('DELETE', `${base()}/${flow.id}`)).body).toEqual({ success: true });
    expect((await call('GET', `${base()}/${flow.id}`)).body).toEqual({ code: 'ERR_WORKFLOW_NOT_FOUND' });
    expect((await feedOf(flow.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED', 'UPDATED']);
  });

  it('refuses a taken name, a bad body and an unknown workflow', async () => {
    await createFlow('Unique');
    const clash = await call('POST', base(), { name: 'Unique', description: '' });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ code: 'ERR_WORKFLOW_NAME_EXISTS' });
    expect((await call('POST', base(), { name: '', description: '' })).status).toBe(400);
    expect((await call('POST', base(), { name: 'x', extra: 1 })).status).toBe(400);
    const other = await createFlow('Other');
    expect((await call('PATCH', `${base()}/${other.id}`, { name: 'Unique' })).status).toBe(409);
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
    expect((await call('PUT', `${base()}/missing/canvas`, { elements: {}, connectors: {} })).status).toBe(404);
  });

  it('saves a canvas, resolves the elements to endpoints, processes, events and jobs, and reads it back', async () => {
    const flow = await createFlow('Drawn');
    const saved = await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas());
    expect(saved.body).toEqual({ success: true });
    const view = bodyOf<Workflow>(await call('GET', `${base()}/${flow.id}`));
    const byId = new Map(view.elements.map((element) => [element.id, element]));
    expect(byId.get('a')).toMatchObject({ type: 'actor', label: 'Ann' });
    expect(byId.get('e')).toMatchObject({ type: 'endpoint', label: 'GET /orders', detail: 'orders', refId: endpointId });
    expect(byId.get('p')).toMatchObject({ type: 'process', label: 'Reserve', refId: processId });
    expect(byId.get('v')).toMatchObject({ type: 'event', label: 'OrderPlaced' });
    expect(byId.get('j')).toMatchObject({ type: 'cronJob', label: 'nightly' });
    expect(view.connectors.map((connector) => connector.id).sort()).toEqual(['c1', 'c2', 'c3', 'c4']);
    const canvas = await readCanvas(flow.id);
    expect(canvas.version).toBe(1);
    expect(Object.keys(canvas.elements).sort()).toEqual(['a', 'e', 'j', 'p', 'v']);
  });

  it('shows a deleted target as missing and drops an arrow into nowhere', async () => {
    const flow = await createFlow('Stale');
    await call('PUT', `${base()}/${flow.id}/canvas`, {
      elements: { g: { type: 'endpoint', endpointId: 'gone' }, h: { type: 'actor', name: 'Bob' }, u: { type: 'unknown' } },
      connectors: { k1: { originId: 'h', destinationId: 'g' }, k2: { originId: 'h', destinationId: 'u' } },
    });
    const view = bodyOf<Workflow>(await call('GET', `${base()}/${flow.id}`));
    expect(view.elements.find((element) => element.id === 'g')).toMatchObject({ label: '', missing: true });
    expect(view.elements.some((element) => element.id === 'u')).toBe(false);
    expect(view.connectors.map((connector) => connector.id)).toEqual(['k1']);
  });

  it('locks the canvas by version: a stale write answers 409, a current one bumps the version', async () => {
    const flow = await createFlow('Locked');
    const first = await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas(0));
    expect(first.body).toEqual({ success: true, version: 1 });
    const stale = await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas(0));
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'ERR_WORKFLOW_CHANGED' });
    expect((await call('PUT', `${base()}/${flow.id}/canvas`, { elements: {}, connectors: {}, version: 1 })).body).toEqual({ success: true, version: 2 });
    expect((await readCanvas(flow.id)).version).toBe(2);
    expect((await call('PUT', `${base()}/${flow.id}/canvas`, { elements: {}, connectors: {} })).body).toEqual({ success: true });
    expect((await readCanvas(flow.id)).version).toBe(3);
  });

  it('places elements saved without a position in columns along the arrows, below the drawn ones, and keeps the drawn ones', async () => {
    const flow = await createFlow('Unplaced');
    const elements = { a: { type: 'actor', name: 'Ann', position: { x: 40, y: 0 } }, e: { type: 'endpoint', endpointId }, p: { type: 'process', processId } };
    const saved = await call('PUT', `${base()}/${flow.id}/canvas`, { elements, connectors: { c1: { originId: 'a', destinationId: 'e' }, c2: { originId: 'e', destinationId: 'p' } } });
    expect(saved.status).toBe(200);
    const canvas = await readCanvas(flow.id);
    expect(Object.fromEntries(Object.entries(canvas.elements).map(([id, element]) => [id, (element as { position: unknown }).position]))).toEqual({
      a: { x: 40, y: 0 },
      e: { x: 280, y: 160 },
      p: { x: 560, y: 160 },
    });
  });

  it('refuses a malformed canvas and an arrow into a process of another service', async () => {
    const flow = await createFlow('Bad');
    expect((await call('PUT', `${base()}/${flow.id}/canvas`, { elements: [], connectors: {} })).status).toBe(400);
    expect((await call('PUT', `${base()}/${flow.id}/canvas`, { elements: {}, connectors: {}, version: -1 })).status).toBe(400);
    const foreign = await call('PUT', `${base()}/${flow.id}/canvas`, {
      elements: { e: { type: 'endpoint', endpointId }, p: { type: 'process', processId: otherProcessId } },
      connectors: { c: { originId: 'e', destinationId: 'p' } },
    });
    expect(foreign.status).toBe(400);
    expect(foreign.body).toMatchObject({ code: 'ERR_WORKFLOW_ARROW_INTO_FOREIGN_PROCESS' });
    expect((await readCanvas(flow.id)).version).toBe(0);
  });

  it('serves the saved canvas as an editor document', async () => {
    const flow = await createFlow('Shared');
    await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas());
    const { state } = bodyOf<{ state: string }>(await call('GET', `${base()}/${flow.id}/state`));
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(Buffer.from(state, 'base64')));
    expect(Object.keys(doc.getMap('elements').toJSON()).sort()).toEqual(['a', 'e', 'j', 'p', 'v']);
    expect((doc.getMap('connectors').toJSON() as Record<string, { originId: string }>).c1?.originId).toBe('a');
    expect((await call('GET', `${base()}/missing/state`)).status).toBe(404);
  });

  it('lists the palette and derives the service dependencies from the arrows', async () => {
    const flow = await createFlow('Calls');
    await call('PUT', `${base()}/${flow.id}/canvas`, {
      elements: { e1: { type: 'endpoint', endpointId }, e2: { type: 'endpoint', endpointId: otherEndpointId }, ev: { type: 'event', eventId } },
      connectors: { c1: { originId: 'e1', destinationId: 'e2' }, c2: { originId: 'ev', destinationId: 'e2' } },
    });
    const palette = bodyOf<Record<string, { id: string; label: string; serviceId?: string }[]>>(await call('GET', `${base()}/palette`));
    expect(palette.endpoints.find((entry) => entry.id === endpointId)).toMatchObject({ label: 'GET /orders', serviceId });
    expect(palette.events.map((entry) => entry.label)).toContain('OrderPlaced');
    expect(palette.processes.map((entry) => entry.label)).toContain('Reserve');
    expect(palette.services.map((entry) => entry.label).sort()).toEqual(['billing', 'orders']);
    expect(palette.cronJobs.map((entry) => entry.label)).toContain('nightly');
    const dependencies = bodyOf<{ fromServiceId: string; toServiceId: string; workflows: { name: string }[] }[]>(await call('GET', `${base()}/service-dependencies`));
    expect(dependencies.filter((entry) => entry.workflows.some((known) => known.name === 'Calls'))).toEqual([{ fromServiceId: serviceId, toServiceId: otherServiceId, workflows: [expect.objectContaining({ name: 'Calls' })] }]);
  });

  it('writes a canvas save as an UPDATED entry with a diff, and none when nothing changed', async () => {
    const flow = await createFlow('Audited');
    const canvas = buildCanvas();
    await call('PUT', `${base()}/${flow.id}/canvas`, canvas);
    await call('PUT', `${base()}/${flow.id}/canvas`, canvas);
    const feed = await feedOf(flow.id);
    expect(feed.map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED']);
    expect(feed.find((entry) => entry.action === 'UPDATED')?.diff).toHaveProperty('canvas');
  });

  it('restores an earlier canvas, drops targets that are gone, and brings a deleted workflow back', async () => {
    const flow = await createFlow('Restored');
    await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas());
    await call('PUT', `${base()}/${flow.id}/canvas`, { elements: { a: { type: 'actor', name: 'Only' } }, connectors: {} });
    expect((await restore(flow.id, 2)).status).toBe(200);
    expect(Object.keys((await readCanvas(flow.id)).elements).sort()).toEqual(['a', 'e', 'j', 'p', 'v']);
    expect((await readCanvas(flow.id)).version).toBe(3);
    const doomed = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Tmp' }));
    const event = bodyOf<{ id: string }>(await call('POST', `project/${slug}/events`, { name: 'Tmp', payloadDataTypeId: doomed.id }));
    await call('PUT', `${base()}/${flow.id}/canvas`, { elements: { a: { type: 'actor', name: 'Ann' }, t: { type: 'event', eventId: event.id } }, connectors: { c: { originId: 'a', destinationId: 't' } } });
    await call('PUT', `${base()}/${flow.id}/canvas`, { elements: {}, connectors: {} });
    const check = bodyOf<Check>(await call('GET', `project/${slug}/events/${event.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual([]);
    await call('DELETE', `project/${slug}/events/${event.id}`);
    expect((await restore(flow.id, 5)).status).toBe(200);
    expect(Object.keys((await readCanvas(flow.id)).elements)).toEqual(['a']);
    expect((await readCanvas(flow.id)).connectors).toEqual({});
    await call('DELETE', `${base()}/${flow.id}`);
    expect((await restore(flow.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${flow.id}`)).status).toBe(200);
  });
});

describe('cascades that cut the canvas', () => {
  it('names the drawing workflows in can-delete and blocks without a cascade', async () => {
    const flow = await createFlow('Names');
    await call('PUT', `${base()}/${flow.id}/canvas`, buildCanvas());
    const check = bodyOf<Check>(await call('GET', `project/${slug}/events/${eventId}/can-delete`));
    expect(check).toMatchObject({ canDelete: false, references: [{ type: 'workflow', items: expect.arrayContaining([{ id: flow.id, label: 'Names' }]) }] });
    expect((await call('DELETE', `project/${slug}/events/${eventId}`)).body).toMatchObject({ code: 'ERR_EVENT_IN_USE' });
    expect((await call('DELETE', `project/${slug}/cron-jobs/${jobId}`)).body).toMatchObject({ code: 'ERR_CRON_JOB_IN_USE' });
  });

  it('cuts a deleted event, job and process out of every workflow with their arrows, and records each change', async () => {
    const one = await createFlow('CutOne');
    const two = await createFlow('CutTwo');
    await call('PUT', `${base()}/${one.id}/canvas`, buildCanvas());
    await call('PUT', `${base()}/${two.id}/canvas`, { elements: { v: { type: 'event', eventId }, a: { type: 'actor', name: 'Zed' } }, connectors: { c: { originId: 'a', destinationId: 'v' } } });
    const eventCheck = bodyOf<Check>(await call('GET', `project/${slug}/events/${eventId}/can-delete`));
    expect((await call('DELETE', `project/${slug}/events/${eventId}`, {}, 'cascade=true&plan=stale')).status).toBe(409);
    expect((await call('DELETE', `project/${slug}/events/${eventId}`, {}, `cascade=true&plan=${eventCheck.planHash}`)).status).toBe(200);
    expect(Object.keys((await readCanvas(one.id)).elements).sort()).toEqual(['a', 'e', 'j', 'p']);
    expect(Object.keys((await readCanvas(one.id)).connectors).sort()).toEqual(['c1', 'c2', 'c4']);
    expect((await readCanvas(two.id)).connectors).toEqual({});
    expect((await readCanvas(two.id)).version).toBe(2);
    expect((await feedOf(two.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'UPDATED', 'UPDATED']);

    const jobCheck = bodyOf<Check>(await call('GET', `project/${slug}/cron-jobs/${jobId}/can-delete`));
    expect((await call('DELETE', `project/${slug}/cron-jobs/${jobId}`, {}, `cascade=true&plan=${jobCheck.planHash}`)).status).toBe(200);
    expect(Object.keys((await readCanvas(one.id)).elements).sort()).toEqual(['a', 'e', 'p']);

    const processPath = `project/${slug}/services/${serviceId}/processes/${processId}`;
    const processCheck = bodyOf<Check>(await call('GET', `${processPath}/can-delete`));
    expect((await call('DELETE', processPath, {}, `cascade=true&plan=${processCheck.planHash}`)).status).toBe(200);
    expect(Object.keys((await readCanvas(one.id)).elements).sort()).toEqual(['a', 'e']);
    expect(Object.keys((await readCanvas(one.id)).connectors)).toEqual(['c1']);
  });

  it('cuts the endpoints, processes and the service element of a deleted service', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'doomed' }));
    const endpoint = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${service.id}/endpoints`, { name: 'x', method: 'GET', path: '/x' }));
    const process = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services/${service.id}/processes`, { name: 'Doomed process', description: '' }));
    const flow = await createFlow('ServiceCut');
    await call('PUT', `${base()}/${flow.id}/canvas`, {
      elements: { s: { type: 'service', serviceId: service.id }, e: { type: 'endpoint', endpointId: endpoint.id }, p: { type: 'process', processId: process.id }, k: { type: 'endpoint', endpointId: otherEndpointId }, a: { type: 'actor', name: 'Ann' } },
      connectors: { c1: { originId: 'a', destinationId: 's' }, c2: { originId: 'a', destinationId: 'k' }, c3: { originId: 'e', destinationId: 'p' } },
    });
    const check = bodyOf<Check>(await call('GET', `project/${slug}/services/${service.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['endpoint', 'process', 'workflow']);
    expect((await call('DELETE', `project/${slug}/services/${service.id}`)).body).toMatchObject({ code: 'ERR_SERVICE_IN_USE' });
    expect((await call('DELETE', `project/${slug}/services/${service.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    const canvas = await readCanvas(flow.id);
    expect(Object.keys(canvas.elements).sort()).toEqual(['a', 'k']);
    expect(Object.keys(canvas.connectors)).toEqual(['c2']);
    expect((await feedOf(flow.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'UPDATED', 'UPDATED']);
  });

  it('cuts a deleted database and the events of a deleted data type', async () => {
    const database = bodyOf<{ id: string }>(await call('POST', `project/${slug}/databases`, { name: 'main' }));
    const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Owned' }));
    const event = bodyOf<{ id: string }>(await call('POST', `project/${slug}/events`, { name: 'OwnedEvent', payloadDataTypeId: type.id }));
    const flow = await createFlow('DbCut');
    await call('PUT', `${base()}/${flow.id}/canvas`, {
      elements: { d: { type: 'database', databaseId: database.id }, v: { type: 'event', eventId: event.id }, a: { type: 'actor', name: 'Ann' } },
      connectors: { c1: { originId: 'a', destinationId: 'd', access: 'read' }, c2: { originId: 'a', destinationId: 'v' } },
    });
    const dbCheck = bodyOf<Check>(await call('GET', `project/${slug}/databases/${database.id}/can-delete`));
    expect((await call('DELETE', `project/${slug}/databases/${database.id}`, {}, `cascade=true&plan=${dbCheck.planHash}`)).status).toBe(200);
    const typeCheck = bodyOf<Check>(await call('GET', `project/${slug}/data-types/${type.id}/can-delete`));
    expect((await call('DELETE', `project/${slug}/data-types/${type.id}`, {}, `cascade=true&plan=${typeCheck.planHash}`)).status).toBe(200);
    expect(Object.keys((await readCanvas(flow.id)).elements)).toEqual(['a']);
    expect((await readCanvas(flow.id)).connectors).toEqual({});
  });
});
