import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-events-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Event = { id: string; name: string; description: string | null; payloadDataTypeId: string };
type Feed = { action: string }[];

let projectId = '';
let slug = '';
let typeId = '';

const base = () => `project/${slug}/events`;
const restore = (id: string, version: number) => call('POST', `history/${projectId}/history/EVENT/${id}/restore`, { version });

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Events');
  projectId = project.id;
  slug = project.slug;
  typeId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Payload', fields: [{ name: 'id', type: 'string', isRequired: true, isArray: false }] })).id;
});

describe('event routes', () => {
  it('creates, reads, lists, updates and deletes an event', async () => {
    const made = await call('POST', base(), { name: 'OrderPlaced', description: 'A cart was paid', payloadDataTypeId: typeId });
    expect(made.status).toBe(201);
    const event = bodyOf<Event>(made);
    expect(event).toMatchObject({ name: 'OrderPlaced', payloadDataTypeId: typeId, description: 'A cart was paid' });
    expect(bodyOf<Event>(await call('GET', `${base()}/${event.id}`)).name).toBe('OrderPlaced');
    expect(bodyOf<Event[]>(await call('GET', base())).map((row) => row.id)).toContain(event.id);
    expect(bodyOf<Event>(await call('PATCH', `${base()}/${event.id}`, { name: 'OrderPaid', description: '' }))).toMatchObject({ name: 'OrderPaid', description: null, payloadDataTypeId: typeId });
    expect((await call('GET', `${base()}/${event.id}/can-delete`)).body).toMatchObject({ canDelete: true });
    expect((await call('DELETE', `${base()}/${event.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${event.id}`)).body).toEqual({ code: 'ERR_EVENT_NOT_FOUND' });
  });

  it('refuses a taken name, an unknown payload type, a bad body and an unknown event', async () => {
    await call('POST', base(), { name: 'Shipped', payloadDataTypeId: typeId });
    expect((await call('POST', base(), { name: 'Shipped', payloadDataTypeId: typeId })).body).toMatchObject({ code: 'ERR_EVENT_NAME_EXISTS' });
    expect((await call('POST', base(), { name: 'Other', payloadDataTypeId: 'missing' })).body).toEqual({ code: 'ERR_DATA_TYPE_NOT_FOUND' });
    expect((await call('POST', base(), { name: '', payloadDataTypeId: typeId })).status).toBe(400);
    expect((await call('POST', base(), { name: 'NoType' })).status).toBe(400);
    const event = bodyOf<Event>(await call('POST', base(), { name: 'Third', payloadDataTypeId: typeId }));
    expect((await call('PATCH', `${base()}/${event.id}`, { name: 'Shipped' })).status).toBe(409);
    expect((await call('PATCH', `${base()}/${event.id}`, { payloadDataTypeId: 'missing' })).status).toBe(404);
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
  });

  it('blocks a delete while a connection holds the event, and a data type delete takes its events with history', async () => {
    const event = bodyOf<Event>(await call('POST', base(), { name: 'Drawn', payloadDataTypeId: typeId }));
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'listener' }));
    const handler = bodyOf<{ id: string }>(await call('POST', `project/${slug}/functions`, { name: 'OnDrawn', serviceId: service.id }));
    expect((await call('POST', `project/${slug}/connections`, { from: { type: 'event', id: event.id }, to: { type: 'function', id: handler.id } })).status).toBe(201);
    expect((await call('DELETE', `${base()}/${event.id}`)).body).toMatchObject({ code: 'ERR_EVENT_IN_USE' });
    const own = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Own' }));
    const held = bodyOf<Event>(await call('POST', base(), { name: 'Held', payloadDataTypeId: own.id }));
    const check = bodyOf<{ canDelete: boolean; planHash: string; references: { type: string }[] }>(await call('GET', `project/${slug}/data-types/${own.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toContain('event');
    expect((await call('DELETE', `project/${slug}/data-types/${own.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${held.id}`)).status).toBe(404);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${held.id}`));
    expect(feed.map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
  });

  it('restores an earlier version, brings a deleted event back and drops one whose type is gone', async () => {
    const event = bodyOf<Event>(await call('POST', base(), { name: 'Rewind', description: 'old', payloadDataTypeId: typeId }));
    await call('PATCH', `${base()}/${event.id}`, { name: 'Rewind2', description: 'new' });
    expect((await restore(event.id, 1)).status).toBe(200);
    expect(bodyOf<Event>(await call('GET', `${base()}/${event.id}`))).toMatchObject({ name: 'Rewind', description: 'old' });
    await call('DELETE', `${base()}/${event.id}`);
    expect((await restore(event.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${event.id}`)).status).toBe(200);
    await call('DELETE', `${base()}/${event.id}`);
    await getDb().event.deleteMany({ where: { project_id: projectId } });
    await getDb().dataType.deleteMany({ where: { id: typeId } });
    expect((await restore(event.id, 1)).body).toEqual({ code: 'ERR_DATA_TYPE_NOT_FOUND' });
  });
});
