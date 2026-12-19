import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-processes-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Process = { id: string; serviceId: string; name: string; description: string };
type Job = { id: string; name: string; description: string | null; schedule: string; timezone: string };
type Feed = { entityType: string; action: string; version: number }[];

let projectId = '';
let slug = '';
let serviceId = '';

const restore = (type: string, id: string, version: number) => call('POST', `history/${projectId}/history/${type}/${id}/restore`, { version });
const feedOf = async (id: string) => bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityId=${id}`));

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Jobs');
  projectId = project.id;
  slug = project.slug;
  serviceId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'worker' })).id;
});

describe('process routes', () => {
  const base = () => `project/${slug}/services/${serviceId}/processes`;

  it('creates, reads, lists, updates and deletes a process, and lists them for the whole project', async () => {
    const made = await call('POST', base(), { name: 'Checkout', description: 'Pays the cart' });
    expect(made.status).toBe(201);
    const process = bodyOf<Process>(made);
    expect(process).toMatchObject({ name: 'Checkout', serviceId, description: 'Pays the cart' });
    expect(bodyOf<Process>(await call('GET', `${base()}/${process.id}`)).name).toBe('Checkout');
    expect(bodyOf<Process[]>(await call('GET', base())).map((row) => row.name)).toContain('Checkout');
    expect(bodyOf<Process[]>(await call('GET', `project/${slug}/processes`)).map((row) => row.id)).toContain(process.id);
    expect(bodyOf<Process>(await call('PATCH', `${base()}/${process.id}`, { description: 'Pays' }))).toMatchObject({ name: 'Checkout', description: 'Pays' });
    expect((await call('GET', `${base()}/${process.id}/can-delete`)).body).toMatchObject({ canDelete: true });
    expect((await call('DELETE', `${base()}/${process.id}`)).status).toBe(200);
    expect((await call('GET', `${base()}/${process.id}`)).body).toEqual({ code: 'ERR_PROCESS_NOT_FOUND' });
  });

  it('refuses a taken name across services, a bad body and an unknown service', async () => {
    const other = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'other' }));
    await call('POST', base(), { name: 'Unique', description: '' });
    const clash = await call('POST', `project/${slug}/services/${other.id}/processes`, { name: 'Unique', description: '' });
    expect(clash.status).toBe(409);
    expect(clash.body).toMatchObject({ code: 'ERR_PROCESS_NAME_EXISTS' });
    expect((await call('POST', base(), { name: '', description: '' })).status).toBe(400);
    expect((await call('POST', base(), { name: 'x', extra: 1 })).status).toBe(400);
    expect((await call('POST', `project/${slug}/services/missing/processes`, { name: 'x', description: '' })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    const wrongService = bodyOf<Process>(await call('POST', base(), { name: 'Mine', description: '' }));
    expect((await call('GET', `project/${slug}/services/${other.id}/processes/${wrongService.id}`)).status).toBe(404);
  });

  it('blocks a delete while a workflow draws the process, and writes history for each change', async () => {
    const process = bodyOf<Process>(await call('POST', base(), { name: 'Drawn', description: '' }));
    await call('PATCH', `${base()}/${process.id}`, { description: 'a' });
    const now = new Date();
    await getDb().workflow.create({ data: { id: crypto.randomUUID(), project_id: projectId, name: 'Flow', description: '', elements: { e1: { type: 'process', processId: process.id } }, connectors: {}, created_at: now, updated_at: now } });
    const check = bodyOf<{ canDelete: boolean; references: { type: string }[] }>(await call('GET', `${base()}/${process.id}/can-delete`));
    expect(check.references.map((group) => group.type)).toEqual(['workflow']);
    const blocked = await call('DELETE', `${base()}/${process.id}`);
    expect(blocked.status).toBe(409);
    expect(blocked.body).toMatchObject({ code: 'ERR_PROCESS_IN_USE' });
    expect((await call('DELETE', `${base()}/${process.id}`, {}, 'cascade=true')).body).toMatchObject({ code: 'ERR_DELETE_PLAN_REQUIRED' });
    expect((await feedOf(process.id)).map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED']);
  });

  it('restores an earlier version and brings a deleted process back; a service delete records the processes', async () => {
    const process = bodyOf<Process>(await call('POST', base(), { name: 'Phoenix', description: 'old' }));
    await call('PATCH', `${base()}/${process.id}`, { name: 'Phoenix2', description: 'new' });
    expect((await restore('PROCESS', process.id, 1)).status).toBe(200);
    expect(bodyOf<Process>(await call('GET', `${base()}/${process.id}`))).toMatchObject({ name: 'Phoenix', description: 'old' });
    await call('DELETE', `${base()}/${process.id}`);
    expect((await restore('PROCESS', process.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${process.id}`)).status).toBe(200);
    const doomed = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'doomed' }));
    const inside = bodyOf<Process>(await call('POST', `project/${slug}/services/${doomed.id}/processes`, { name: 'Inside', description: '' }));
    const check = bodyOf<{ planHash: string }>(await call('GET', `project/${slug}/services/${doomed.id}/can-delete`));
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
    const badSchedule = await call('POST', base(), { name: 'bad', schedule: 'every day', timezone: 'UTC' });
    expect(badSchedule.body).toMatchObject({ details: [{ field: 'schedule', code: 'ERR_CRON_JOB_SCHEDULE_INVALID' }] });
    expect((await call('POST', base(), { name: 'bad', schedule: '0 * * * *', timezone: 'Mars/Base' })).status).toBe(400);
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
  });

  it('blocks a delete while a workflow draws the job, writes history and restores', async () => {
    const job = bodyOf<Job>(await call('POST', base(), { name: 'drawn-job', description: 'old', schedule: '0 1 * * *', timezone: 'UTC' }));
    await call('PATCH', `${base()}/${job.id}`, { description: 'new', schedule: '0 2 * * *' });
    expect((await restore('CRON_JOB', job.id, 1)).status).toBe(200);
    expect(bodyOf<Job>(await call('GET', `${base()}/${job.id}`))).toMatchObject({ description: 'old', schedule: '0 1 * * *' });
    const now = new Date();
    await getDb().workflow.create({ data: { id: crypto.randomUUID(), project_id: projectId, name: 'Flow2', description: '', elements: { e1: { type: 'cronJob', cronJobId: job.id } }, connectors: {}, created_at: now, updated_at: now } });
    expect((await call('DELETE', `${base()}/${job.id}`)).body).toMatchObject({ code: 'ERR_CRON_JOB_IN_USE' });
    expect((await feedOf(job.id)).map((entry) => entry.action).sort()).toEqual(['CREATED', 'REVERTED', 'UPDATED']);
    const gone = bodyOf<Job>(await call('POST', base(), { name: 'gone', schedule: '0 1 * * *', timezone: 'UTC' }));
    await call('DELETE', `${base()}/${gone.id}`);
    expect((await restore('CRON_JOB', gone.id, 1)).status).toBe(200);
    expect((await call('GET', `${base()}/${gone.id}`)).status).toBe(200);
  });
});
