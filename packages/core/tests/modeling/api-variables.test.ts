import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-variables-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Variable = { id: string; key: string; value: string | null; kind: string; fileName?: string; masked: boolean; appliesToFutureServices: boolean; serviceIds: string[]; overrides: Record<string, string> };
type Feed = { action: string; version: number }[];

let projectId = '';
let slug = '';
let orders = '';
let billing = '';

const base = () => `project/${slug}/variables`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Vars');
  projectId = project.id;
  slug = project.slug;
  orders = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'orders' })).id;
  billing = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'billing' })).id;
});

describe('variable routes', () => {
  it('creates, reads, lists, updates and deletes a plain variable with services and own values', async () => {
    const made = await call('POST', base(), { key: 'LOG_LEVEL', value: 'info', serviceIds: [orders], overrides: { [billing]: 'debug' } });
    expect(made.status).toBe(201);
    const variable = bodyOf<Variable>(made);
    expect(variable).toMatchObject({ key: 'LOG_LEVEL', value: 'info', kind: 'plaintext', masked: false, appliesToFutureServices: true });
    expect([...variable.serviceIds].sort()).toEqual([orders, billing].sort());
    expect(variable.overrides).toEqual({ [billing]: 'debug' });

    expect(bodyOf<Variable>(await call('GET', `${base()}/${variable.id}`)).value).toBe('info');
    expect(bodyOf<Variable[]>(await call('GET', base())).map((row) => row.key)).toContain('LOG_LEVEL');

    const changed = bodyOf<Variable>(await call('PATCH', `${base()}/${variable.id}`, { value: 'warn', appliesToFutureServices: false }));
    expect(changed).toMatchObject({ value: 'warn', appliesToFutureServices: false });
    expect(changed.overrides).toEqual({ [billing]: 'debug' });
    const narrowed = bodyOf<Variable>(await call('PATCH', `${base()}/${variable.id}`, { serviceIds: [orders] }));
    expect(narrowed.serviceIds).toEqual([orders]);
    expect(narrowed.overrides).toEqual({});

    expect((await call('DELETE', `${base()}/${variable.id}`)).body).toEqual({ success: true });
    expect((await call('GET', `${base()}/${variable.id}`)).body).toEqual({ code: 'ERR_ENV_VAR_NOT_FOUND' });
    expect(await getDb().variableServiceAssociation.count({ where: { variable_id: variable.id } })).toBe(0);
  });

  it('keeps an empty default apart from none, and an empty body works with the defaults', async () => {
    expect(bodyOf<Variable>(await call('POST', base(), { key: 'EMPTY', value: '' })).value).toBe('');
    const none = bodyOf<Variable>(await call('POST', base(), { key: 'NONE' }));
    expect(none).toMatchObject({ value: null, kind: 'plaintext', masked: false, appliesToFutureServices: true, serviceIds: [], overrides: {} });
  });

  it('never stores or returns a value for a secret, a masked variable or a file', async () => {
    const secret = bodyOf<Variable>(await call('POST', base(), { key: 'API_TOKEN', kind: 'secret', serviceIds: [orders] }));
    expect(secret).toMatchObject({ kind: 'secret', value: null, masked: false });
    const masked = bodyOf<Variable>(await call('POST', base(), { key: 'DB_PASSWORD', value: 'hunter2', masked: true, serviceIds: [orders], overrides: { [billing]: 'other' } }));
    expect(masked).toMatchObject({ kind: 'plaintext', masked: true, value: null, overrides: {} });
    const file = bodyOf<Variable>(await call('POST', base(), { key: 'KEY_PATH', kind: 'file', fileName: 'private_key' }));
    expect(file).toMatchObject({ kind: 'file', fileName: 'private_key', value: null });

    const rows = await getDb().environmentVariables.findMany({ where: { id: { in: [secret.id, masked.id, file.id] } } });
    expect(rows.map((row) => row.value)).toEqual([null, null, null]);
    expect((await getDb().variableServiceAssociation.findMany({ where: { variable_id: masked.id } })).map((row) => row.override_value)).toEqual([null, null]);
    expect(JSON.stringify(bodyOf<Variable[]>(await call('GET', base())))).not.toContain('hunter2');
  });

  it('drops the value and the own values when a variable turns masked or secret', async () => {
    const made = bodyOf<Variable>(await call('POST', base(), { key: 'TURNS', value: 'plain', overrides: { [orders]: 'own' } }));
    const masked = bodyOf<Variable>(await call('PATCH', `${base()}/${made.id}`, { masked: true }));
    expect(masked).toMatchObject({ masked: true, value: null, overrides: {}, serviceIds: [orders] });
    expect((await getDb().environmentVariables.findUnique({ where: { id: made.id } }))?.value).toBeNull();
    const secret = bodyOf<Variable>(await call('PATCH', `${base()}/${made.id}`, { kind: 'secret' }));
    expect(secret).toMatchObject({ kind: 'secret', masked: false, value: null });
    expect((await call('PATCH', `${base()}/${made.id}`, { value: 'again' })).body).toMatchObject({ details: [{ field: 'value', code: 'ERR_ENV_VAR_SECRET_HAS_VALUE' }] });
  });

  it('refuses a taken key, a bad body, a secret with a value and an unknown service', async () => {
    await call('POST', base(), { key: 'TAKEN' });
    expect((await call('POST', base(), { key: 'TAKEN' })).body).toMatchObject({ code: 'ERR_ENV_VAR_KEY_EXISTS' });
    expect((await call('POST', base(), { key: 'bad key' })).status).toBe(400);
    expect((await call('POST', base(), { key: 'X', unknown: 1 })).status).toBe(400);
    expect((await call('POST', base(), { key: 'S', kind: 'secret', value: 'x' })).body).toMatchObject({ details: [{ field: 'value', code: 'ERR_ENV_VAR_SECRET_HAS_VALUE' }] });
    expect((await call('POST', base(), { key: 'F', kind: 'file' })).body).toMatchObject({ details: [{ field: 'fileName', code: 'ERR_ENV_VAR_FILE_NAME_REQUIRED' }] });
    expect((await call('POST', base(), { key: 'F2', kind: 'file', fileName: '../etc' })).status).toBe(400);
    expect((await call('POST', base(), { key: 'NOSVC', serviceIds: ['missing'] })).body).toEqual({ code: 'ERR_SERVICE_NOT_FOUND' });
    expect(await getDb().environmentVariables.findFirst({ where: { key: 'NOSVC' } })).toBeNull();
    const other = bodyOf<Variable>(await call('POST', base(), { key: 'OTHER' }));
    expect((await call('PATCH', `${base()}/${other.id}`, { key: 'TAKEN' })).status).toBe(409);
    expect((await call('PATCH', `${base()}/${other.id}`, { fileName: 'x' })).body).toMatchObject({ details: [{ field: 'fileName', code: 'ERR_ENV_VAR_FILE_NAME_INVALID' }] });
    expect((await call('PATCH', `${base()}/missing`, { value: 'x' })).status).toBe(404);
    expect((await call('GET', 'project/none/variables')).body).toEqual({ code: 'ERR_PROJECT_NOT_FOUND' });
  });

  it('imports by key: creates the new ones, replaces the ones that exist, and refuses a duplicate key', async () => {
    await call('POST', base(), { key: 'IMPORTED', value: 'old', serviceIds: [orders] });
    const result = bodyOf<{ created: number; updated: number; variables: Variable[] }>(
      await call('POST', `${base()}/import`, {
        variables: [
          { key: 'IMPORTED', value: 'new', serviceIds: [billing] },
          { key: 'FRESH', value: 'v', serviceIds: [orders], overrides: { [billing]: 'own' } },
          { key: 'HIDDEN', value: 'secret-text', masked: true },
        ],
      }),
    );
    expect(result).toMatchObject({ created: 2, updated: 1 });
    expect(result.variables.find((row) => row.key === 'IMPORTED')).toMatchObject({ value: 'new', serviceIds: [billing] });
    expect(result.variables.find((row) => row.key === 'HIDDEN')).toMatchObject({ value: null, masked: true });
    expect((await call('POST', `${base()}/import`, { variables: [{ key: 'A' }, { key: 'A' }] })).body).toMatchObject({ details: [{ field: 'variables.1.key', code: 'ERR_ENV_VAR_KEY_EXISTS' }] });
    expect((await call('POST', `${base()}/import`, { variables: [] })).status).toBe(400);
    expect((await call('POST', `${base()}/import`, { variables: [{ key: 'GHOST', serviceIds: ['missing'] }] })).status).toBe(404);
  });

  it('writes history without values, and refuses a restore like the SaaS does', async () => {
    const made = bodyOf<Variable>(await call('POST', base(), { key: 'AUDITED', value: 'one' }));
    await call('PATCH', `${base()}/${made.id}`, { masked: true });
    await call('PATCH', `${base()}/${made.id}`, { serviceIds: [orders] });
    await call('DELETE', `${base()}/${made.id}`);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=ENVIRONMENT_VARIABLE&entityId=${made.id}`));
    expect(feed.map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED', '3:UPDATED', '4:DELETED']);
    const versions = bodyOf<{ state: Record<string, unknown> | null }[]>(await call('GET', 'history/versions', {}, `projectId=${projectId}&entityType=ENVIRONMENT_VARIABLE&entityId=${made.id}`));
    expect(JSON.stringify(versions)).not.toContain('"one"');
    expect(versions.some((row) => row.state && 'value' in row.state)).toBe(false);
    const restored = await call('POST', `history/${projectId}/history/ENVIRONMENT_VARIABLE/${made.id}/restore`, { version: 1 });
    expect(restored.body).toMatchObject({ code: 'ERR_ENV_VAR_RESTORE_NOT_SUPPORTED' });
  });

  it('shows a variable association in the can-delete plan of its service', async () => {
    const service = bodyOf<{ id: string }>(await call('POST', `project/${slug}/services`, { name: 'carrier' }));
    await call('POST', base(), { key: 'CARRIED', serviceIds: [service.id] });
    const check = bodyOf<{ canDelete: boolean; references: { type: string; items: { label: string }[] }[] }>(await call('GET', `project/${slug}/services/${service.id}/can-delete`));
    expect(check.canDelete).toBe(false);
    expect(check.references.find((group) => group.type === 'variable-association')?.items.map((item) => item.label)).toContain('CARRIED');
  });
});
