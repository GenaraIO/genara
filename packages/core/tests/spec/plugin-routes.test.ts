import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-plugin-routes-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = 'https://registry.test';

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { setRegistryFetch } = await import('../../src/plugins/registry');

type Row = { id: string; version: string; path: string; artifactId: string; local?: boolean };
type Installation = { pluginId: string; pluginPath: string; enabled: boolean; version: string; config: { options: Record<string, unknown> }; alsoEnabled?: string[] };

let registryDown = false;
const requested: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fakeRegistry = async (input: string): Promise<Response> => {
  requested.push(input);
  if (registryDown) throw new Error('offline');
  // Nobody is signed in here, so every read goes to /public; the fake answers the same rows either way.
  const route = input.replace('https://registry.test', '').replace(/^\/public(?=\/)/, '');
  if (route === '/catalog') return json([{ id: 'acme/remote-only', path: 'acme/remote-only', artifactId: 'acme/remote-only', version: '2.0.0', vendor: 'Acme', description: 'x', dependencies: {} }]);
  if (route === '/artifacts/acme/remote-only') return json([{ version: '2.0.0', publishedAt: '2026-01-01T00:00:00.000Z', yanked: false }, { version: '1.0.0', publishedAt: '2025-01-01T00:00:00.000Z', yanked: true }]);
  return json({ code: 'nope' }, 404);
};

let slug = '';
const project = (area: string) => `project/${slug}/${area}`;

beforeAll(async () => {
  await prepareData(['genara-db']);
  slug = (await createTestProject('Plugins')).slug;
  setRegistryFetch(fakeRegistry);
});
afterAll(() => setRegistryFetch(null));

describe('plugin catalog', () => {
  it('mirrors the registry and answers a clear code when it is down', async () => {
    const catalog = await call('GET', 'plugin/catalog');
    expect(bodyOf<Row[]>(catalog).map((row) => row.id)).toEqual(['acme/remote-only']);
    registryDown = true;
    const down = await call('GET', 'plugin/catalog');
    expect(down.status).toBe(503);
    expect(down.body).toMatchObject({ code: 'ERR_REGISTRY_UNAVAILABLE' });
    registryDown = false;
    // Switched off, the registry is no failure: the local plugins are the catalog, here none.
    process.env.GENARA_REGISTRY_URL = '';
    const off = await call('GET', 'plugin/catalog');
    expect(off.status).toBe(200);
    expect(off.body).toEqual([]);
    process.env.GENARA_REGISTRY_URL = 'https://registry.test';
  });

  it('lists versions of a remote plugin and refuses an unknown one', async () => {
    const versions = bodyOf<{ version: string; yanked: boolean }[]>(await call('GET', 'plugin/artifacts/acme/remote-only'));
    expect(versions.map((row) => row.version)).toEqual(['2.0.0', '1.0.0']);
    expect((await call('GET', 'plugin/artifacts/acme/remote-only/9.9.9')).status).toBe(404);
  });

  it('adds a local directory, lays it over the catalog and removes it again', async () => {
    const added = await call('POST', 'plugin/local', { path: PLUGINS });
    expect(added.status).toBe(201);
    const rows = bodyOf<Row[]>(await call('GET', 'plugin/catalog'));
    expect(rows.find((row) => row.id === 'genara/monorepo-base')).toMatchObject({ local: true, artifactId: 'genara/monorepo-base' });
    expect(rows.some((row) => row.id === 'acme/remote-only')).toBe(true);
    expect((await call('POST', 'plugin/local', { path: PLUGINS })).status).toBe(409);
    expect((await call('POST', 'plugin/local', { path: join(dir, 'missing') })).body).toMatchObject({ code: 'ERR_LOCAL_PLUGIN_PATH_MISSING' });
    const local = bodyOf<{ id: string }[]>(await call('GET', 'plugin/local'));
    expect(local).toHaveLength(1);
    registryDown = true;
    expect((await call('GET', 'plugin/catalog')).status).toBe(200);
    registryDown = false;
    expect((await call('DELETE', `plugin/local/${local[0]!.id}`)).status).toBe(204);
  });
});

describe('project plugin installation', () => {
  it('installs with its dependencies, configures, pins a version and refuses to drop a base', async () => {
    await call('POST', 'plugin/local', { path: PLUGINS });
    const typescript = bodyOf<Row[]>(await call('GET', 'plugin/catalog')).find((row) => row.id === 'genara/typescript');
    expect(typescript).toBeDefined();
    const on = await call('PATCH', project('plugins/genara/typescript'), { enabled: true });
    expect(on.status).toBe(200);
    const installed = bodyOf<Installation>(on);
    expect(installed).toMatchObject({ pluginPath: 'genara/typescript', enabled: true, version: typescript!.version });
    expect(installed.alsoEnabled?.length).toBeGreaterThan(0);
    const list = bodyOf<Installation[]>(await call('GET', project('plugins')));
    expect(list.every((row) => row.enabled)).toBe(true);
    expect((await call('PATCH', project('plugins/genara/typescript'), { config: { options: { nope: true } } })).body).toMatchObject({ code: 'ERR_PLUGIN_CONFIG_INVALID' });
    expect((await call('PATCH', project('plugins/genara/typescript'), { version: '0.0.1' })).body).toMatchObject({ code: 'ERR_PLUGIN_VERSION_INVALID' });
    const base = installed.alsoEnabled![0]!;
    expect((await call('PATCH', project(`plugins/${base}`), { enabled: false })).body).toMatchObject({ code: 'ERR_PLUGIN_DEPENDENCY_REQUIRED_BY' });
    expect((await call('PATCH', project('plugins/genara/typescript'), { enabled: false })).status).toBe(200);
    expect((await call('PATCH', project('plugins/acme/unknown'), { enabled: true })).status).toBe(404);
    // Without a registry a plugin no local one is, is not found, not a missing registry.
    process.env.GENARA_REGISTRY_URL = '';
    expect((await call('PATCH', project('plugins/nestjs/genara-nestjs'), { enabled: true })).body).toMatchObject({ code: 'ERR_PLUGIN_NOT_FOUND' });
    expect((await call('GET', 'plugin/artifacts/nestjs/genara-nestjs')).body).toMatchObject({ code: 'ERR_PLUGIN_NOT_FOUND' });
    process.env.GENARA_REGISTRY_URL = 'https://registry.test';
  });

  it('removes an enabled base and switches off what builds on it, and a disabled plugin alone', async () => {
    const on = bodyOf<Installation>(await call('PATCH', project('plugins/genara/typescript'), { enabled: true }));
    const base = bodyOf<Installation[]>(await call('GET', project('plugins'))).find((row) => row.enabled && row.pluginPath !== 'genara/typescript')!.pluginId;
    const removed = await call('DELETE', project(`plugins/${base}`));
    expect(removed.status).toBe(200);
    expect(bodyOf<{ alsoDisabled: string[] }>(removed).alsoDisabled).toContain(on.pluginId);
    const rows = bodyOf<Installation[]>(await call('GET', project('plugins')));
    expect(rows.some((row) => row.pluginId === base)).toBe(false);
    expect(rows.find((row) => row.pluginPath === 'genara/typescript')?.enabled).toBe(false);
    expect(bodyOf<{ alsoDisabled: string[] }>(await call('DELETE', project('plugins/genara/typescript'))).alsoDisabled).toEqual([]);
    expect((await call('DELETE', project('plugins/genara/typescript'))).status).toBe(404);
  });
});

describe('enabled left out', () => {
  it('switches a fresh install on with its dependencies, honours enabled false and keeps an existing state', async () => {
    const own = (await createTestProject('Plugin defaults')).slug;
    const route = (path: string) => `project/${own}/plugins/${path}`;
    const fresh = bodyOf<Installation>(await call('PATCH', route('genara/typescript'), {}));
    expect(fresh).toMatchObject({ pluginPath: 'genara/typescript', enabled: true });
    expect(fresh.alsoEnabled?.length).toBeGreaterThan(0);
    expect(bodyOf<Installation>(await call('PATCH', route('genara/typescript'), {})).enabled).toBe(true);

    const other = (await createTestProject('Plugin defaults off')).slug;
    const otherRoute = (path: string) => `project/${other}/plugins/${path}`;
    expect(bodyOf<Installation>(await call('PATCH', otherRoute('genara/monorepo-base'), { enabled: false })).enabled).toBe(false);
    expect(bodyOf<Installation>(await call('PATCH', otherRoute('genara/monorepo-base'), {})).enabled).toBe(false);
  });
});
