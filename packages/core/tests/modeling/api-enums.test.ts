import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-enums-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Enum = { id: string; name: string; description: string | null; kind: string; members: { name: string; value: string | number }[] };
type Feed = { action: string }[];

let projectId = '';
let slug = '';

const base = () => `project/${slug}/enums`;
const restore = (id: string, version: number) => call('POST', `history/${projectId}/history/ENUM/${id}/restore`, { version });
const members = (...names: string[]) => names.map((name) => ({ name, value: name.toLowerCase() }));

beforeAll(async () => {
  await prepareData();
  const project = await createTestProject('Enums');
  projectId = project.id;
  slug = project.slug;
});

describe('enum routes', () => {
  it('keeps the enum, the subset and the rules of a field a request does not name, and clears them on null', async () => {
    const kind = bodyOf<Enum>(await call('POST', base(), { name: 'Kind', kind: 'string', members: members('Open', 'Closed') }));
    const field = { name: 'kind', type: 'STRING', isRequired: true, isArray: false };
    const types = `project/${slug}/data-types`;
    const { id } = bodyOf<{ id: string }>(await call('POST', types, { name: 'Loan', fields: [{ ...field, isNullable: true, constraints: { minLength: 1 }, enumId: kind.id, enumValues: ['open'] }] }));
    const update = async (more: object) => bodyOf<{ fields: object[] }>(await call('PATCH', `${types}/${id}`, { fields: [{ ...field, ...more }] })).fields[0];
    expect(await update({})).toMatchObject({ isNullable: true, constraints: { minLength: 1 }, enumId: kind.id, enumValues: ['open'] });
    expect(await update({ isNullable: false, constraints: null, enumId: null })).toMatchObject({ isNullable: false, constraints: null, enumId: null, enumValues: null });
    expect((await call('DELETE', `${types}/${id}`)).status).toBe(200);
    expect((await call('DELETE', `${base()}/${kind.id}`)).status).toBe(200);
  });

  it('creates, reads, lists by name, updates and deletes an enum', async () => {
    const made = await call('POST', base(), { name: 'Status', description: 'Order status', kind: 'string', members: members('Open', 'Closed') });
    expect(made.status).toBe(201);
    const row = bodyOf<Enum>(made);
    expect(row).toMatchObject({ name: 'Status', kind: 'string', description: 'Order status' });
    await call('POST', base(), { name: 'Level', kind: 'number', members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] });
    expect(bodyOf<Enum[]>(await call('GET', base())).map((each) => each.name)).toEqual(['Level', 'Status']);
    expect(bodyOf<Enum>(await call('GET', `${base()}/${row.id}`)).members).toHaveLength(2);
    const updated = bodyOf<Enum>(await call('PATCH', `${base()}/${row.id}`, { members: members('Open', 'Closed', 'Paused'), description: null }));
    expect(updated).toMatchObject({ name: 'Status', description: null });
    expect(updated.members).toHaveLength(3);
    expect((await call('DELETE', `${base()}/${row.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${row.id}`)).body).toEqual({ code: 'ERR_ENUM_NOT_FOUND' });
  });

  it('refuses a taken name, duplicate members, a value of the wrong kind, an empty list and an unknown enum', async () => {
    await call('POST', base(), { name: 'Color', kind: 'string', members: members('Red') });
    expect((await call('POST', base(), { name: 'Color', kind: 'string', members: members('Red') })).body).toMatchObject({ code: 'ERR_ENUM_NAME_TAKEN' });
    const twice = await call('POST', base(), { name: 'Twice', kind: 'string', members: [{ name: 'A', value: 'x' }, { name: 'A', value: 'y' }] });
    expect(twice.status).toBe(400);
    expect(twice.body).toMatchObject({ code: 'ERR_ENUM_INVALID' });
    expect((await call('POST', base(), { name: 'Wrong', kind: 'number', members: [{ name: 'A', value: 'text' }] })).status).toBe(400);
    expect((await call('POST', base(), { name: 'Empty', kind: 'string', members: [] })).status).toBe(400);
    expect((await call('POST', base(), { name: 'bad name!', kind: 'string', members: members('A') })).status).toBe(400);
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
  });

  it('keeps a used enum: no delete, no removed value, no changed kind; the check lists the users', async () => {
    const status = bodyOf<Enum>(await call('POST', base(), { name: 'Used', kind: 'string', members: members('One', 'Two') }));
    await call('POST', `project/${slug}/data-types`, { name: 'Holder', fields: [{ name: 'state', type: 'string', isRequired: false, isArray: false, enumId: status.id, enumValues: ['two'] }] });
    const check = bodyOf<{ canDelete: boolean; references: { type: string; items: { label: string }[] }[] }>(await call('GET', `${base()}/${status.id}/can-delete`));
    expect(check.canDelete).toBe(false);
    expect(check.references[0]).toMatchObject({ type: 'field', items: [{ label: 'Holder.state' }] });
    expect((await call('DELETE', `${base()}/${status.id}`)).body).toMatchObject({ code: 'ERR_ENUM_IN_USE', params: { usages: 'Holder.state' } });
    expect((await call('PATCH', `${base()}/${status.id}`, { members: members('One') })).body).toMatchObject({ code: 'ERR_ENUM_REFERENCE_BROKEN' });
    expect((await call('PATCH', `${base()}/${status.id}`, { members: members('Two', 'Three') })).status).toBe(200);
  });

  it('writes history, restores an earlier version and a deleted enum', async () => {
    const row = bodyOf<Enum>(await call('POST', base(), { name: 'Phase', kind: 'string', members: members('A') }));
    await call('PATCH', `${base()}/${row.id}`, { name: 'Phase2', members: members('A', 'B') });
    expect((await restore(row.id, 1)).status).toBe(200);
    expect(bodyOf<Enum>(await call('GET', `${base()}/${row.id}`))).toMatchObject({ name: 'Phase' });
    await call('DELETE', `${base()}/${row.id}`);
    expect((await restore(row.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${row.id}`)).status).toBe(200);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${row.id}`));
    expect(feed.map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED', 'REVERTED', 'REVERTED', 'UPDATED']);
    await call('DELETE', `${base()}/${row.id}`);
    await call('POST', base(), { name: 'Phase', kind: 'string', members: members('Z') });
    expect((await restore(row.id, 1)).body).toMatchObject({ code: 'ERR_ENUM_NAME_TAKEN' });
  });
});
