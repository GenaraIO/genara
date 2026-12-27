import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-plugin-routes-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = 'https://registry.test';

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { setRegistryFetch } = await import('../../src/plugins/registry');

type Row = { id: string; version: string; path: string; artifactId: string; local?: boolean };
type Installation = { pluginId: string; pluginPath: string; enabled: boolean; version: string; config: { options: Record<string, unknown> }; alsoEnabled?: string[] };

// Plugins the registry offers besides, once a test needs them.
const more: { id: string; dependencies?: Record<string, string>; conflictsWith?: string[] }[] = [];
let registryDown = false;
const requested: string[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const fakeRegistry = async (input: string): Promise<Response> => {
  requested.push(input);
  if (registryDown) throw new Error('offline');
  // Nobody is signed in here, so every read goes to /public; the fake answers the same rows either way.
  const route = input.replace('https://registry.test', '').replace(/^\/public(?=\/)/, '');
  if (route === '/catalog') return json([{ id: 'acme/remote-only', path: 'acme/remote-only', artifactId: 'acme/remote-only', version: '2.0.0', vendor: 'Acme', description: 'x', dependencies: {} }, ...more.map((row) => ({ path: row.id, artifactId: row.id, version: '1.0.0', vendor: 'Acme', description: 'x', dependencies: {}, target: 'project', ...row }))]);
  if (more.some((row) => route === `/artifacts/${row.id}`)) return json([{ version: '1.0.0', publishedAt: '2026-01-01T00:00:00.000Z', yanked: false }]);
  if (route === '/artifacts/acme/remote-only') return json([{ version: '2.0.0', publishedAt: '2026-01-01T00:00:00.000Z', yanked: false }, { version: '1.0.0', publishedAt: '2025-01-01T00:00:00.000Z', yanked: true }]);
  return json({ code: 'nope' }, 404);
};

let slug = '';
const project = (area: string) => `project/${slug}/${area}`;

beforeAll(async () => {
  await prepareData();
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
    const added = await call('POST', 'local/plugins', { path: PLUGINS });
    expect(added.status).toBe(201);
    const rows = bodyOf<Row[]>(await call('GET', 'plugin/catalog'));
    expect(rows.find((row) => row.id === 'genara/monorepo-base')).toMatchObject({ local: true, artifactId: 'genara/monorepo-base' });
    expect(rows.some((row) => row.id === 'acme/remote-only')).toBe(true);
    expect((await call('POST', 'local/plugins', { path: PLUGINS })).status).toBe(409);
    expect((await call('POST', 'local/plugins', { path: join(dir, 'missing') })).body).toMatchObject({ code: 'ERR_LOCAL_PLUGIN_PATH_MISSING' });
    const local = bodyOf<{ id: string }[]>(await call('GET', 'local/plugins'));
    expect(local).toHaveLength(1);
    registryDown = true;
    expect((await call('GET', 'plugin/catalog')).status).toBe(200);
    registryDown = false;
    expect((await call('DELETE', `local/plugins/${local[0]!.id}`)).status).toBe(204);
  });
});

describe('project plugin installation', () => {
  it('installs with its dependencies, configures, pins a version and refuses to drop a base', async () => {
    await call('POST', 'local/plugins', { path: PLUGINS });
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

  it('removes a base with everything that builds on it, settings included, except what keep names', async () => {
    more.push({ id: 'acme/base' }, { id: 'acme/mid', dependencies: { 'acme/base': '^1.0.0' } }, { id: 'acme/top', dependencies: { 'acme/mid': '^1.0.0' } });
    const own = (await createTestProject('Plugin removal')).slug;
    const route = (path: string) => `project/${own}/plugins/${path}`;
    const list = async () => bodyOf<Installation[]>(await call('GET', route(''))).map((row) => row.pluginId).sort();
    expect(bodyOf<Installation>(await call('PATCH', route('acme/top'), {})).alsoEnabled).toEqual(['acme/mid', 'acme/base']);

    const kept = await call('DELETE', route('acme/base'), {}, 'keep=acme/top&keep=acme/mid');
    expect(kept.status).toBe(200);
    expect(kept.body).toEqual({ pluginId: 'acme/base', version: '1.0.0', alsoDisabled: [] });
    expect(await list()).toEqual(['acme/mid', 'acme/top']);

    await call('PATCH', route('acme/base'), {});
    expect(bodyOf<{ alsoDisabled: string[] }>(await call('DELETE', route('acme/base'), {}, 'keep=acme/top')).alsoDisabled).toEqual(['acme/mid']);
    expect(await list()).toEqual(['acme/top']);

    // A plugin that stays without its base keeps working on its own settings; a new version of it brings the base back.
    expect(bodyOf<Installation>(await call('PATCH', route('acme/top'), { config: {} })).alsoEnabled).toBeUndefined();
    expect(bodyOf<Installation>(await call('PATCH', route('acme/top'), { version: '1.0.0' })).alsoEnabled).toEqual(['acme/mid', 'acme/base']);
    expect(bodyOf<{ alsoDisabled: string[] }>(await call('DELETE', route('acme/base'))).alsoDisabled).toEqual(['acme/mid', 'acme/top']);
    expect(await list()).toEqual([]);
    expect((await call('DELETE', route('acme/base'))).status).toBe(404);
    expect((await call('DELETE', route('acme/base'), {}, 'keep=')).body).toMatchObject({ code: 'ERR_PLUGIN_CONFIG_INVALID' });
  });

  it('refuses what an installed plugin conflicts with, and leaves such a one out of an update', async () => {
    more.push({ id: 'acme/rival', conflictsWith: ['acme/base'] });
    const own = (await createTestProject('Plugin conflicts')).slug;
    const route = (path: string) => `project/${own}/plugins/${path}`;
    await call('PATCH', route('acme/mid'), {});
    expect((await call('PATCH', route('acme/rival'), {})).body).toMatchObject({ code: 'ERR_PLUGIN_CONFLICT', params: { conflictsWith: 'acme/base' } });
    await call('DELETE', route('acme/base'), {}, 'keep=acme/mid');
    expect((await call('PATCH', route('acme/rival'), {})).status).toBe(200);
    const updated = await call('PATCH', route('acme/mid'), { version: '1.0.0' });
    expect(updated.status).toBe(200);
    expect(bodyOf<Installation>(updated).alsoEnabled).toBeUndefined();
    await call('DELETE', route('acme/mid'));
    expect((await call('PATCH', route('acme/mid'), {})).body).toMatchObject({ code: 'ERR_PLUGIN_DEPENDENCY_CONFLICT', params: { conflictsWith: 'acme/rival' } });
  });
});

describe('the old switch', () => {
  it('installs without enabled, removes with enabled false once every dependent is named, and changes nothing with true', async () => {
    const own = (await createTestProject('Plugin switch')).slug;
    const route = (path: string) => `project/${own}/plugins/${path}`;
    const fresh = bodyOf<Installation>(await call('PATCH', route('genara/typescript'), {}));
    expect(fresh).toMatchObject({ pluginPath: 'genara/typescript', enabled: true });
    const base = fresh.alsoEnabled![0]!;
    expect((await call('PATCH', route('genara/typescript'), { enabled: true })).body).toMatchObject({ enabled: true });

    expect((await call('PATCH', route(base), { enabled: false })).body).toMatchObject({ code: 'ERR_PLUGIN_DEPENDENCY_REQUIRED_BY', params: { requiredBy: ['genara/typescript'] } });
    const off = await call('PATCH', route(base), { enabled: false, alsoDisable: ['genara/typescript'] });
    expect(off.body).toMatchObject({ pluginId: base, enabled: false });
    expect(bodyOf<Installation[]>(await call('GET', route('')))).toEqual([]);
    expect((await call('PATCH', route(base), { enabled: false })).status).toBe(404);

    await call('PATCH', route('genara/typescript'), {});
    expect((await call('PATCH', route(base), { enabled: false, keep: ['genara/typescript'] })).status).toBe(200);
    expect(bodyOf<Installation[]>(await call('GET', route(''))).map((row) => row.pluginId)).toEqual(['genara/typescript']);
  });
});
