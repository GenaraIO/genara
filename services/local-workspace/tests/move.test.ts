import { afterAll, afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { useDataDir } from '../../../packages/core/tests/use-data-dir';

const dir = mkdtempSync(path.join(tmpdir(), 'genara-move-'));
const KEYS = ['GENARA_DATA_DIR', 'PROJECT_DB_DATABASE_URL', 'HISTORY_DB_DATABASE_URL', 'LOCAL_DB_DATABASE_URL', 'GENARA_PROJECTS_DIR', 'GENARA_HOME', 'GENARA_PAT', 'GENARA_API_BASE', 'GENARA_PROJECT_URL', 'GENARA_CREDENTIALS_FILE'] as const;
const before = Object.fromEntries(KEYS.map((key) => [key, process.env[key]]));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = path.join(dir, 'projects');
process.env.GENARA_HOME = path.join(dir, 'home');
delete process.env.GENARA_PROJECT_URL;

const { buildMoveError, findOrganization, formatMoved, isSameRender, listUnpublished, moveProject, pinStoredIds, planMove } = await import('../src/move');
const { runMoveProject } = await import('../src/extension');
const { RegistryError } = await import('../../../packages/core/src/plugins/registry');
const { callLocalApi } = await import('../src/local-api');
const { readProjectFolder } = await import('../../../packages/core/src/project-folder-db');
const { buildProjectSpecificationFromDb } = await import('../../../packages/core/src/spec/export');
const { importLocalProject } = await import('../src/local-project');

const ORG = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const written = { services: 1, endpoints: 0, dataTypes: 2, databases: 0, flows: 0, variables: 2, plugins: 1 };
const sent: { method: string; path: string; body: any }[] = [];
let sync: { status: number; body: unknown };
let answer: { status: number; body: unknown };
let organizations: { status: number; body: unknown };
const platform = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(request) {
    const url = new URL(request.url);
    sent.push({ method: request.method, path: url.pathname, body: request.method === 'POST' ? await request.json() : undefined });
    const reply = url.pathname.endsWith('/organizations/mine') ? organizations : url.pathname.endsWith('/sync') ? sync : answer;
    return Response.json(reply.body, { status: reply.status });
  },
});
const signedIn = { apiBase: `http://127.0.0.1:${platform.port}`, pat: 'genara_pat_test' } as never;

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const variable = (key: string, name: string, kind: string, value: string) => ({ [key]: { id: key, name, kind, value } });
const specification = {
  id,
  name: 'Shop',
  slug: 'shop',
  services: { s1: { id: 'aaaaaaaa-1111-4111-8111-111111111111', name: 'orders' } },
  variables: { ...variable('aaaaaaaa-2222-4222-8222-222222222221', 'LOG_LEVEL', 'plaintext', 'info'), ...variable('aaaaaaaa-2222-4222-8222-222222222222', 'STRIPE_KEY', 'secret', 'sk_live_do_not_send') },
};
const file = path.join(dir, 'spec.json');
writeFileSync(file, JSON.stringify(specification));
let count = 0;
// A local project of its own per test: a move ends it.
async function makeLocal(): Promise<{ id: string; slug: string; folder: string }> {
  count += 1;
  const folder = path.join(dir, `shop-${count}`);
  const { id: projectId, slug } = await importLocalProject(file, folder, undefined);
  return { id: projectId, slug, folder: realpathSync(folder) };
}
const readPointer = (folder: string): unknown => JSON.parse(readFileSync(path.join(folder, '.genara', 'project.json'), 'utf8'));
const snapshot = (folder: string): string => path.join(folder, '.genara', 'spec.json');

const cwd = process.cwd();
beforeEach(() => {
  sent.length = 0;
  answer = { status: 201, body: { id: 'p-1', name: 'Shop', slug: 'shop-2', written, skippedPlugins: [], repinnedPlugins: [], migrationNotes: [] } };
  sync = { status: 200, body: { spec: { id: 'p-1' }, changeSet: { ops: [] } } };
  organizations = { status: 200, body: [{ orgId: ORG, handle: 'acme' }, { orgId: 'x', handle: null }] };
  process.env.GENARA_PAT = 'genara_pat_test';
  process.env.GENARA_API_BASE = `http://127.0.0.1:${platform.port}`;
});
afterEach(() => process.chdir(cwd));
afterAll(() => {
  platform.stop(true);
  for (const key of KEYS) before[key] === undefined ? delete process.env[key] : (process.env[key] = before[key]);
  rmSync(dir, { recursive: true, force: true });
});

async function capture(run: () => Promise<void>): Promise<string> {
  const log = spyOn(console, 'log').mockImplementation(() => {});
  try {
    await run();
    return log.mock.calls.map((call) => String(call[0])).join('\n');
  } finally {
    log.mockRestore();
  }
}

const trashOf = async (): Promise<{ id: string }[]> => (await callLocalApi({ method: 'GET', segments: ['project-service', 'trash'] })).body as { id: string }[];
const edit = (search: string, replace: string) => ({ op: 'edit' as const, path: 'a.ts', expectedSha256: '', edits: [{ search, replace }] });

describe('genara studio move-project', () => {
  it('creates the project on the platform, links the folder and puts the local one in the trash', async () => {
    const local = await makeLocal();
    const pointer = path.join(local.folder, '.genara', 'project.json');
    writeFileSync(pointer, JSON.stringify({ projectId: local.id, backend: 'local', format: { '*.ts': 'prettier' } }));
    process.chdir(local.folder);
    const text = await capture(() => runMoveProject({ project: local.id }));

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: 'POST', path: '/api/project-service/project-platform/import-spec', body: { name: 'Shop' } });
    expect(Object.keys(sent[0]!.body)).toEqual(['name', 'specification']);
    expect(Object.values<any>(sent[0]!.body.specification.services).map((service) => service.name)).toEqual(['orders']);
    expect(readPointer(local.folder)).toEqual({ projectId: 'p-1', backend: 'cloud', format: { '*.ts': 'prettier' } });
    expect((await trashOf()).map((row) => row.id)).toContain(local.id);
    expect(existsSync(snapshot(local.folder))).toBe(false);
    expect(text).toContain('Moved Shop to the platform (slug shop-2): 1 service, 2 data types, 2 variables, 1 plugin');
    expect(text).toContain('Next: genara pull brings the code the platform renders');
  });

  it('leaves the folder to the platform: restored, the local project has another one', async () => {
    const local = await makeLocal();
    process.chdir(local.folder);
    await capture(() => runMoveProject({ project: local.id }));
    expect((await callLocalApi({ method: 'POST', segments: ['project-service', local.id, 'restore'] })).status).toBe(200);
    expect(await readProjectFolder(local.id)).toBe(path.join(dir, 'projects', 'shop-2'));
  });

  it('never sends the value of a secret variable, and names it as one to enter', async () => {
    const local = await makeLocal();
    process.chdir(local.folder);
    const shown = await capture(() => runMoveProject({ project: local.id, plan: true, slug: 'store', organization: 'acme' }));
    expect(shown).toContain('Project    Shop (slug store)');
    expect(shown).toContain('Owner      acme');
    expect(shown).toContain('Values to enter there: STRIPE_KEY');
    expect(sent.map((request) => request.method)).toEqual(['GET']);
    expect(readPointer(local.folder)).toEqual({ projectId: local.id, backend: 'local' });

    const answered = JSON.parse(await capture(() => runMoveProject({ project: local.id, json: true, slug: 'store', organization: 'ACME' })));
    expect(answered).toMatchObject({ id: 'p-1', slug: 'shop-2', localProjectId: local.id, url: `http://127.0.0.1:${platform.port}/projects`, written });
    expect(sent.at(-1)!.body).toMatchObject({ slug: 'store', namespaceId: ORG });
    expect(Object.values<any>(sent.at(-1)!.body.specification.variables).map((row) => row.value)).toEqual(['info', '']);
    expect(JSON.stringify(sent)).not.toContain('sk_live_do_not_send');
  });

  it('takes the specification of the platform as base where it renders the same, else keeps the local one', async () => {
    for (const [answered, isKept] of [
      [{ status: 200, body: { spec: { id: 'p-1' }, changeSet: { ops: [edit('a\nb\n', 'b\na\n')] } } }, false],
      [{ status: 200, body: { spec: { id: 'p-1' }, changeSet: { ops: [edit('a\n', 'c\n')] } } }, true],
      [{ status: 400, body: { code: 'ERR_RENDER_FAILED' } }, true],
    ] as const) {
      const local = await makeLocal();
      const specification = JSON.stringify(await buildProjectSpecificationFromDb(local.id));
      writeFileSync(snapshot(local.folder), specification);
      process.chdir(local.folder);
      sync = answered;
      const text = await capture(() => runMoveProject({ project: local.id }));
      expect(sent.at(-1)).toMatchObject({ path: '/api/code-generator-service/p-1/sync', body: { previousSpec: { id: local.id } } });
      expect(readFileSync(snapshot(local.folder), 'utf8')).toBe(isKept ? specification : '{"id":"p-1"}');
      expect(text).toContain(isKept ? 'genara pull brings the code the platform renders' : 'now work on the platform');
    }
  });

  it('refuses the wrong input before anything is sent, and changes nothing', async () => {
    const [local, other] = [await makeLocal(), await makeLocal()];
    process.chdir(other.folder);
    await expect(runMoveProject({})).rejects.toMatchObject({ code: 'usage' });
    await expect(runMoveProject({ project: 'nope' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(runMoveProject({ project: local.id })).rejects.toMatchObject({ code: 'not_linked' });
    writeFileSync(snapshot(local.folder), '{"id":"older"}');
    await expect(planMove({ project: local.id }, signedIn, local.folder)).rejects.toMatchObject({ code: 'conflict_exists', hint: expect.stringContaining('genara pull') });
    delete process.env.GENARA_PAT;
    process.env.GENARA_CREDENTIALS_FILE = path.join(dir, 'none.json');
    await expect(runMoveProject({ project: other.id })).rejects.toMatchObject({ code: 'not_logged_in' });
    expect(sent).toHaveLength(0);
    expect(readPointer(local.folder)).toEqual({ projectId: local.id, backend: 'local' });
  });

  it('keeps everything local when the platform refuses', async () => {
    const local = await makeLocal();
    process.chdir(local.folder);
    answer = { status: 409, body: { code: 'ERR_PROJECT_SLUG_EXISTS' } };
    await expect(runMoveProject({ project: local.id })).rejects.toMatchObject({ code: 'http_error', status: 409 });
    expect(readPointer(local.folder)).toEqual({ projectId: local.id, backend: 'local' });
    expect((await trashOf()).map((row) => row.id)).not.toContain(local.id);
  });

  it('says what is left to do when the local project is gone before it reaches the trash', async () => {
    const local = await makeLocal();
    const plan = await planMove({ project: local.id }, signedIn, local.folder);
    await callLocalApi({ method: 'DELETE', segments: ['project-service', local.id] });
    await expect(moveProject(signedIn, plan)).rejects.toMatchObject({ message: expect.stringContaining('this folder is linked to it') });
  });

  it('names the plugins the platform cannot install', async () => {
    const versions = async (id: string) => {
      if (id === 'acme/local') throw new RegistryError('ERR_REGISTRY_REJECTED', 'no such plugin', 404);
      if (id === 'acme/down') throw new RegistryError('ERR_REGISTRY_UNAVAILABLE', 'down', 503);
      return [{ version: '1.0.0', publishedAt: '', yanked: false }, { version: '0.9.0', publishedAt: '', yanked: true }];
    };
    const pins = [{ id: 'genara/a', version: '1.0.0' }, { id: 'genara/b', version: '0.9.0' }, { id: 'genara/c', version: '2.0.0' }, { id: 'acme/local', version: '1.0.0' }];
    expect(await listUnpublished(pins, versions)).toEqual(['genara/b 0.9.0', 'genara/c 2.0.0', 'acme/local 1.0.0']);
    await expect(listUnpublished([{ id: 'acme/down', version: '1.0.0' }], versions)).rejects.toMatchObject({ code: 'ERR_REGISTRY_UNAVAILABLE' });
  });

  it('puts each plugin under its stored id, wherever the specification names it', async () => {
    const pinned = await pinStoredIds({ name: 'Shop', plugins: [{ id: 'genara/prisma', version: '1.0.0' }], fields: { a: { dataTypePlugin: 'genara/prisma', description: 'made by genara/prisma' } } }, async (id) => `0000/${id.split('/')[1]}`);
    expect(pinned).toEqual({ name: 'Shop', plugins: [{ id: '0000/prisma', version: '1.0.0' }], fields: { a: { dataTypePlugin: '0000/prisma', description: 'made by genara/prisma' } } });
  });

  it('counts lines in another order as the same render, a new line or file as another', () => {
    const render = (...ops: any[]) => isSameRender({ spec: {}, changeSet: { ops } });
    expect(render()).toBe(true);
    expect(render(edit('a\nb', 'b\na'), { op: 'edit', path: '.genara/spec.json', expectedSha256: '', edits: [{ search: 'x', replace: 'y' }] })).toBe(true);
    expect(render(edit('a', 'a\na'))).toBe(false);
    expect(render({ op: 'create', path: 'b.ts', content: '' })).toBe(false);
  });

  it('finds an organization by its slug, takes an id unasked, and names the ones there are', async () => {
    expect(await findOrganization(signedIn, ORG)).toEqual({ id: ORG, handle: ORG });
    expect(sent).toHaveLength(0);
    expect(await findOrganization(signedIn, 'Acme')).toEqual({ id: ORG, handle: 'acme' });
    await expect(findOrganization(signedIn, 'other')).rejects.toMatchObject({ code: 'not_found', hint: 'Yours: acme.' });
    organizations = { status: 200, body: [] };
    await expect(findOrganization(signedIn, 'other')).rejects.toMatchObject({ hint: expect.stringContaining('Leave --organization out') });
    organizations = { status: 403, body: { code: 'ERR_FORBIDDEN' } };
    await expect(findOrganization(signedIn, 'acme')).rejects.toMatchObject({ code: 'http_error', hint: expect.stringContaining('Pass the id') });
  });

  it('turns a refusal into a sentence and the next step', async () => {
    const explain = (status: number, body: object | null) => buildMoveError(status, body, { slug: 'store', organization: { id: ORG, handle: 'acme' } });
    expect(explain(403, { code: 'ERR_PROJECT_LIMIT_REACHED' }).message).toBe('the plan allows no further project (403 ERR_PROJECT_LIMIT_REACHED)');
    expect(explain(409, { code: 'ERR_PROJECT_SLUG_EXISTS' }).message).toStartWith('the slug store is taken');
    expect(explain(403, { code: 'ERR_ORGANIZATION_PROJECT_FORBIDDEN' }).message).toContain('acme');
    expect(explain(403, { code: 'ERR_FORBIDDEN' }).hint).toContain('project-service:write');
    expect(explain(404, null).message).toBe('the platform does not know this call (404)');
    expect(explain(413, null).message).toContain('larger');
    expect(explain(500, null).message).toBe('the platform did not take the project (500)');
    const details = Array.from({ length: 6 }, (_, index) => ({ field: `specification.f${index}`, code: 'ERR_PROJECT_SPEC_INVALID', ...(index === 0 ? { message: 'names Invoice' } : {}) }));
    expect(explain(400, { code: 'ERR_VALIDATION', details }).message).toBe(
      'the platform refused the specification: specification.f0: names Invoice; specification.f1: ERR_PROJECT_SPEC_INVALID; specification.f2: ERR_PROJECT_SPEC_INVALID; specification.f3: ERR_PROJECT_SPEC_INVALID; specification.f4: ERR_PROJECT_SPEC_INVALID … (400 ERR_VALIDATION)',
    );
  });

  it('says which plugins the platform left out or took in another version', () => {
    const lines = formatMoved({ id: 'p-1', name: 'Shop', slug: 'shop', folder: '/work/shop', localProjectId: 'l-1', pullChanges: false, url: 'https://app.genara.io/projects', written: {}, skippedPlugins: ['acme/audit-log'], repinnedPlugins: [{ pluginId: 'genara/prisma', from: '4.28.0', to: '4.30.0' }], migrationNotes: ['a workflow became a flow'] });
    expect(lines).toEqual([
      'Moved Shop to the platform (slug shop): an empty project',
      '  not installed, the platform does not know it: acme/audit-log',
      '  genara/prisma: 4.30.0 instead of 4.28.0, which is not published',
      '  a workflow became a flow',
      '/work/shop is linked to it. The local project is in the trash; its history stays with it.',
      'See it at https://app.genara.io/projects',
      'Next: genara pull and genara model now work on the platform',
    ]);
  });
});
