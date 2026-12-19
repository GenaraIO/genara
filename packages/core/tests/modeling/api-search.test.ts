import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-search-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Hit = { type: string; id: string; title: string; subtitle?: string; serviceId?: string };

let slug = '';
let projectId = '';
let serviceId = '';

const search = (query: string, extra = '') => call('GET', `project/${slug}/search`, {}, `q=${encodeURIComponent(query)}${extra}`);

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Finder');
  slug = project.slug;
  projectId = project.id;
  serviceId = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'payments' })).id;
  await call('POST', `project/${slug}/services/${serviceId}/endpoints`, { name: 'Charge', method: 'POST', path: '/charges' });
  await call('POST', `project/${slug}/services/${serviceId}/processes`, { name: 'settle-payments', description: 'Settles open payments' });
  const type = bodyOf<{ id: string }>(await call('POST', `project/${slug}/data-types`, { name: 'PaymentRequest' }));
  await call('POST', `project/${slug}/events`, { name: 'PaymentSettled', payloadDataTypeId: type.id });
  await call('POST', `project/${slug}/variables`, { key: 'PAYMENT_TIMEOUT', value: 'secretish' });
  const now = new Date();
  await getDb().workflow.create({ data: { id: crypto.randomUUID(), project_id: projectId, name: 'payment flow', description: '', created_at: now, updated_at: now } });
});

describe('search route', () => {
  it('finds a name of every kind, without regard to case, and shapes each hit as the UI reads it', async () => {
    const hits = bodyOf<Hit[]>(await search('PAYMENT'));
    expect(hits.map((hit) => hit.type).sort()).toEqual(['data-type', 'event', 'process', 'service', 'variable', 'workflow']);
    expect(hits.find((hit) => hit.type === 'process')).toMatchObject({ title: 'settle-payments', subtitle: 'payments', serviceId });
    expect(hits.find((hit) => hit.type === 'variable')).toEqual({ type: 'variable', id: expect.any(String), title: 'PAYMENT_TIMEOUT' });
    expect(JSON.stringify(hits)).not.toContain('secretish');
  });

  it('matches an endpoint by its path or its name and titles it with method and path', async () => {
    for (const query of ['charge', '/charg']) {
      const hit = bodyOf<Hit[]>(await search(query)).find((row) => row.type === 'endpoint');
      expect(hit).toMatchObject({ title: 'POST /charges', subtitle: 'Charge · payments' });
    }
  });

  it('answers an empty list for a blank query without scope, the latest changes for a scope, and refuses a bad scope', async () => {
    expect(bodyOf<Hit[]>(await search(''))).toEqual([]);
    expect(bodyOf<Hit[]>(await search('', '&scope=service')).map((hit) => hit.title)).toEqual(['payments']);
    expect(bodyOf<Hit[]>(await search('nothing-like-this'))).toEqual([]);
    expect((await search('x', '&scope=bogus')).status).toBe(400);
    expect((await search('x'.repeat(201))).status).toBe(400);
    expect((await call('GET', 'project/none/search', {}, 'q=a')).body).toEqual({ code: 'ERR_PROJECT_NOT_FOUND' });
  });

  it('keeps to the project it was asked about', async () => {
    const other = await createTestProject('Elsewhere');
    await call('POST', `project/${other.slug}/services`, { name: 'payments-other' });
    expect(bodyOf<Hit[]>(await search('payments-other'))).toEqual([]);
  });
});
