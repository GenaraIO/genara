import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-functions-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Fn = { id: string; serviceId: string; name: string; description: string; inputDataTypeId: string | null; outputDataTypeId: string | null };
type Job = { id: string; name: string; description: string | null; schedule: string; timezone: string };
type Feed = { entityType: string; action: string; version: number }[];

let projectId = '';
let slug = '';
let serviceId = '';

const restore = (type: string, id: string, version: number) => call('POST', `history/${projectId}/history/${type}/${id}/restore`, { version });
const feedOf = async (id: string) => bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${id}`));

beforeAll(async () => {
  await prepareData();
  const project = await createTestProject('Jobs');
  projectId = project.id;
  slug = project.slug;
  serviceId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'worker' })).id;
});

describe('function routes', () => {
  const base = () => `project/${slug}/functions`;
  const connect = (from: string, to: string) => call('POST', `project/${slug}/connections`, { from: { type: 'function', id: from }, to: { type: 'function', id: to } });

  it('creates, reads, lists, updates and deletes a function, with its input and output types', async () => {
    const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'Cart', fields: [] }));
    const made = await call('POST', base(), { name: 'Checkout', description: 'Pays the cart', serviceId, inputDataTypeId: type.id });
    expect(made.status).toBe(201);
    const fn = bodyOf<Fn>(made);
    expect(fn).toMatchObject({ name: 'Checkout', serviceId, description: 'Pays the cart', inputDataTypeId: type.id, outputDataTypeId: null });
    expect(bodyOf<Fn>(await call('GET', `${base()}/${fn.id}`)).name).toBe('Checkout');
    expect(bodyOf<Fn[]>(await call('GET', base(), {}, `serviceId=${serviceId}`)).map((row) => row.id)).toContain(fn.id);
    expect(bodyOf<Fn>(await call('PATCH', `${base()}/${fn.id}`, { description: 'Pays', inputDataTypeId: null, outputDataTypeId: type.id }))).toMatchObject({
      name: 'Checkout', description: 'Pays', inputDataTypeId: null, outputDataTypeId: type.id,
    });
    expect((await call('PATCH', `${base()}/${fn.id}`, { outputDataTypeId: 'missing' })).body).toMatchObject({ code: 'ERR_FUNCTION_DATA_TYPE_NOT_FOUND' });
    expect((await call('GET', `${base()}/${fn.id}/can-delete`)).body).toMatchObject({ canDelete: true });
    expect((await call('DELETE', `${base()}/${fn.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${fn.id}`)).body).toEqual({ code: 'ERR_FUNCTION_NOT_FOUND' });
  });

  it('refuses a taken name across services, a bad body and an unknown service', async () => {
    const other = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'other' }));
    await call('POST', base(), { name: 'Unique', serviceId });
    const clash = await call('POST', base(), { name: 'Unique', serviceId: other.id });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ code: 'ERR_FUNCTION_NAME_EXISTS' });
    expect((await call('POST', base(), { name: '', serviceId })).status).toBe(400);
    expect((await call('POST', base(), { name: 'x', serviceId, extra: 1 })).status).toBe(400);
    expect((await call('POST', base(), { name: 'x', serviceId: 'missing' })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
  });

  it('blocks a delete while connections hold the function, and a cascade with the plan takes them along', async () => {
    const fn = bodyOf<Fn>(await call('POST', base(), { name: 'Connected', serviceId }));
    const caller = bodyOf<Fn>(await call('POST', base(), { name: 'Caller', serviceId }));
    await call('PATCH', `${base()}/${fn.id}`, { description: 'a' });
    expect((await connect(caller.id, fn.id)).status).toBe(201);
    const check = bodyOf<{ canDelete: boolean; planHash: string; references: { type: string }[] }>(await call('GET', `${base()}/${fn.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['connection']);
    const blocked = await call('DELETE', `${base()}/${fn.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: 'ERR_FUNCTION_IN_USE' });
    expect((await call('DELETE', `${base()}/${fn.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await feedOf(fn.id)).map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED']);
    expect((await call('DELETE', `${base()}/${fn.id}`, {}, `cascade=true&plan=${check.planHash}`)).status).toBe(200);
    expect(await getDb().connection.count({ where: { project_id: projectId, to_id: fn.id } })).toBe(0);
  });

  it('restores an earlier version, a deleted function and an old process entry; a service delete records the functions', async () => {
    const fn = bodyOf<Fn>(await call('POST', base(), { name: 'Phoenix', description: 'old', serviceId }));
    await call('PATCH', `${base()}/${fn.id}`, { name: 'Phoenix2', description: 'new' });
    expect((await restore('FUNCTION', fn.id, 1)).status).toBe(200);
    expect(bodyOf<Fn>(await call('GET', `${base()}/${fn.id}`))).toMatchObject({ name: 'Phoenix', description: 'old' });
    await call('DELETE', `${base()}/${fn.id}`);
    expect((await restore('FUNCTION', fn.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${fn.id}`)).status).toBe(200);
    const doomed = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'doomed' }));
    const inside = bodyOf<Fn>(await call('POST', base(), { name: 'Inside', serviceId: doomed.id }));
    const check = bodyOf<{ planHash: string; references: { type: string }[] }>(await call('GET', `project/${slug}/services/${doomed.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toContain('function');
    await call('DELETE', `project/${slug}/services/${doomed.id}`, {}, `cascade=true&plan=${check.planHash}`);
    expect((await feedOf(inside.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'DELETED']);
  });
});

describe('cron job routes', () => {
  const base = () => `project/${slug}/cron-jobs`;

  it('creates, reads, lists, updates and deletes a job', async () => {
    const made = await call('POST', base(), { name: 'nightly', description: 'Cleans up', schedule: '0 3 * * *', timezone: 'Europe/Berlin' });
    expect(made.status).toBe(201);
    const job = bodyOf<Job>(made);
    expect(job).toMatchObject({ name: 'nightly', schedule: '0 3 * * *', timezone: 'Europe/Berlin' });
    expect(bodyOf<Job[]>(await call('GET', base())).map((row) => row.id)).toContain(job.id);
    expect(bodyOf<Job>(await call('PATCH', `${base()}/${job.id}`, { schedule: '*/5 * * * *', description: '' }))).toMatchObject({ schedule: '*/5 * * * *', description: null, timezone: 'Europe/Berlin' });
    expect((await call('GET', `${base()}/${job.id}/can-delete`)).body).toMatchObject({ canDelete: true });
    expect((await call('DELETE', `${base()}/${job.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${job.id}`)).body).toEqual({ code: 'ERR_CRON_JOB_NOT_FOUND' });
  });

  it('refuses a taken name, a bad schedule and zone, and an unknown job', async () => {
    await call('POST', base(), { name: 'hourly', schedule: '0 * * * *', timezone: 'UTC' });
    expect((await call('POST', base(), { name: 'hourly', schedule: '0 * * * *', timezone: 'UTC' })).body).toMatchObject({ code: 'ERR_CRON_JOB_NAME_EXISTS' });
    expect((await call('POST', base(), { name: 'no zone', schedule: '0 * * * *' })).body).toMatchObject({ timezone: 'UTC' });
    const badSchedule = await call('POST', base(), { name: 'bad', schedule: 'every day', timezone: 'UTC' });
    expect(badSchedule.body).toMatchObject({ details: [{ field: 'schedule', code: 'ERR_CRON_JOB_SCHEDULE_INVALID' }] });
    expect((await call('POST', base(), { name: 'bad', schedule: '0 * * * *', timezone: 'Mars/Base' })).status).toBe(400);
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
  });

  it('blocks a delete while a connection starts at the job, writes history and restores', async () => {
    const job = bodyOf<Job>(await call('POST', base(), { name: 'drawn-job', description: 'old', schedule: '0 1 * * *', timezone: 'UTC' }));
    await call('PATCH', `${base()}/${job.id}`, { description: 'new', schedule: '0 2 * * *' });
    expect((await restore('CRON_JOB', job.id, 1)).status).toBe(200);
    expect(bodyOf<Job>(await call('GET', `${base()}/${job.id}`))).toMatchObject({ description: 'old', schedule: '0 1 * * *' });
    const started = bodyOf<Fn>(await call('POST', `project/${slug}/functions`, { name: 'Started', serviceId }));
    // Given the wrong way round: a cron job only starts, so the pair is turned.
    const made = await call('POST', `project/${slug}/connections`, { from: { type: 'function', id: started.id }, to: { type: 'cronJob', id: job.id } });
    expect(bodyOf<{ connection: { from: { type: string } } }>(made).connection.from.type).toBe('cronJob');
    expect((await call('DELETE', `${base()}/${job.id}`)).body).toMatchObject({ code: 'ERR_CRON_JOB_IN_USE' });
    expect((await feedOf(job.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'REVERTED', 'UPDATED']);
    const gone = bodyOf<Job>(await call('POST', base(), { name: 'gone', schedule: '0 1 * * *', timezone: 'UTC' }));
    await call('DELETE', `${base()}/${gone.id}`);
    expect((await restore('CRON_JOB', gone.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${gone.id}`)).status).toBe(200);
  });
});
