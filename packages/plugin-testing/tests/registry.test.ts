import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MemoryStore } from '@genara-io/engine';
import {
  buildReadRoute,
  buildRegistryAuth,
  DEFAULT_REGISTRY_URL,
  findHostNodeModules,
  findRegistryPin,
  getGenaraHome,
  getRegistryUrl,
  loadPinnedPlugin,
  loadRegistryPlugin,
  loadRegistryStack,
  readRegistryArtifact,
  readRegistryCatalog,
  resolveRegistryPins,
  runStack,
  setRegistryFetch,
  type RegistryArtifact,
  type RegistryCatalogRow,
} from '../src/index';

const manifest = (id: string, extra: Record<string, unknown> = {}) => ({
  manifestVersion: 2,
  id,
  version: '1.0.0',
  displayName: id,
  description: 'test plugin',
  vendor: 'Genara',
  engines: { genara: '^2.0.0' },
  main: 'dist/plugin.js',
  target: 'project',
  ownedPaths: ['**'],
  ...extra,
});

const row = (id: string, extra: Record<string, unknown> = {}): RegistryCatalogRow => ({ ...manifest(id, extra), path: id, artifactId: id.replace('genara/', 'ns-1/') });
const pin = (id: string) => ({ id, artifactId: id.replace('genara/', 'ns-1/'), path: id, version: '1.0.0' });

const base64 = (text: string): string => Buffer.from(text, 'utf8').toString('base64');

// A program that writes one file named after its plugin; `export default` like a built plugin.
const artifact = (id: string, extra: Record<string, unknown> = {}): RegistryArtifact => ({
  packageVersion: 1,
  manifest: manifest(id, extra) as RegistryArtifact['manifest'],
  bundle: { formatVersion: 4, entry: 'plugin.js', files: { 'plugin.js': base64(`export default { apply: async (ctx) => { await ctx.workspace.write('${id.replace('/', '-')}.txt', 'ok'); } };`) } },
});

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let home: string;
const seen: { url: string; headers: Record<string, string> }[] = [];

const fake = (routes: Record<string, unknown>) =>
  setRegistryFetch(async (url, init) => {
    seen.push({ url, headers: (init?.headers ?? {}) as Record<string, string> });
    const route = url.replace(getRegistryUrl(), '');
    return route in routes ? json(routes[route]) : json({ code: 'ERR_NOT_FOUND' }, 404);
  });

beforeEach(() => {
  home = mkdtempSync(path.join(tmpdir(), 'genara-home-'));
  process.env.GENARA_HOME = home;
  delete process.env.GENARA_REGISTRY_TOKEN;
  delete process.env.GENARA_REGISTRY_URL;
  seen.length = 0;
});

afterEach(() => {
  setRegistryFetch(null);
  rmSync(home, { recursive: true, force: true });
  delete process.env.GENARA_HOME;
});

describe('where the registry is and who asks', () => {
  it('defaults to registry.genara.io and strips trailing slashes from GENARA_REGISTRY_URL', () => {
    expect(getRegistryUrl()).toBe(DEFAULT_REGISTRY_URL);
    process.env.GENARA_REGISTRY_URL = 'http://localhost:4000//';
    expect(getRegistryUrl()).toBe('http://localhost:4000');
    process.env.GENARA_REGISTRY_URL = '  ';
    expect(getRegistryUrl()).toBe(DEFAULT_REGISTRY_URL);
  });

  it('reads GENARA_HOME, else ~/.genara', () => {
    expect(getGenaraHome()).toBe(home);
    delete process.env.GENARA_HOME;
    expect(getGenaraHome()).toEndWith('.genara');
  });

  it('is anonymous without a token or a login, and then reads /public', () => {
    expect(buildRegistryAuth()).toEqual({});
    expect(buildReadRoute('/catalog')).toBe('/public/catalog');
  });

  it('takes GENARA_REGISTRY_TOKEN before the stored login', () => {
    writeFileSync(path.join(home, 'credentials.json'), JSON.stringify({ pat: 'stored' }));
    process.env.GENARA_REGISTRY_TOKEN = ' env ';
    expect(buildRegistryAuth()).toEqual({ authorization: 'Bearer env' });
    delete process.env.GENARA_REGISTRY_TOKEN;
    expect(buildRegistryAuth()).toEqual({ authorization: 'Bearer stored' });
    expect(buildReadRoute('/catalog')).toBe('/catalog');
  });

  it('sends a stored session as the front-door cookie, and ignores a broken credentials file', () => {
    writeFileSync(path.join(home, 'credentials.json'), JSON.stringify({ sessionId: 's1' }));
    expect(buildRegistryAuth()).toEqual({ cookie: '__Host-sessionId=s1' });
    writeFileSync(path.join(home, 'credentials.json'), '{');
    expect(buildRegistryAuth()).toEqual({});
  });
});

describe('the catalog', () => {
  it('goes over the network without a replaced fetch', async () => {
    const server = Bun.serve({ port: 0, fetch: () => Response.json([row('genara/zod')]) });
    try {
      process.env.GENARA_REGISTRY_URL = `http://127.0.0.1:${server.port}`;
      expect((await readRegistryCatalog()).map((entry) => entry.id)).toEqual(['genara/zod']);
    } finally {
      server.stop(true);
    }
  });

  it('lists the rows with an id, a version and a path, and drops the rest', async () => {
    fake({ '/public/catalog': [row('genara/zod'), { id: 'no-version' }, { id: 'genara/x', version: '1.0.0', path: 'genara/x' }, 'text', null] });
    expect((await readRegistryCatalog()).map((entry) => entry.id)).toEqual(['genara/zod']);
    expect(seen[0]?.url).toBe(`${DEFAULT_REGISTRY_URL}/public/catalog`);
    expect(seen[0]?.headers).toEqual({ accept: 'application/json' });
  });

  it('asks the signed-in route with the credentials', async () => {
    process.env.GENARA_REGISTRY_TOKEN = 'pat';
    fake({ '/catalog': [row('genara/zod')] });
    expect((await readRegistryCatalog()).length).toBe(1);
    expect(seen[0]?.url).toBe(`${DEFAULT_REGISTRY_URL}/catalog`);
    expect(seen[0]?.headers.authorization).toBe('Bearer pat');
  });

  it('refuses a catalog that is not a list, an error status and an unreachable registry', async () => {
    fake({ '/public/catalog': { rows: [] } });
    await expect(readRegistryCatalog()).rejects.toThrow('the registry catalog is not a list');
    fake({});
    await expect(readRegistryCatalog()).rejects.toThrow('registry answered 404 for https://registry.genara.io/public/catalog');
    setRegistryFetch(async () => {
      throw new Error('ECONNREFUSED');
    });
    await expect(readRegistryCatalog()).rejects.toThrow('registry https://registry.genara.io is not reachable: ECONNREFUSED');
  });

  it('finds a row by id and names a missing plugin', () => {
    const catalog = [row('genara/zod')];
    expect(findRegistryPin(catalog, 'genara/zod').path).toBe('genara/zod');
    expect(() => findRegistryPin(catalog, 'genara/none')).toThrow('plugin genara/none is not in the registry catalog');
  });

  it('turns fixed versions into pins, from a given catalog or the registry', async () => {
    const catalog = [{ ...row('genara/zod'), version: '2.0.0' }];
    expect(await resolveRegistryPins({ 'genara/zod': '1.0.0' }, catalog)).toEqual([{ id: 'genara/zod', artifactId: 'ns-1/zod', path: 'genara/zod', version: '1.0.0' }]);
    fake({ '/public/catalog': catalog });
    expect((await resolveRegistryPins({ 'genara/zod': '1.5.0' }))[0]?.version).toBe('1.5.0');
    await expect(resolveRegistryPins({ 'genara/none': '1.0.0' }, catalog)).rejects.toThrow('plugin genara/none is not in the registry catalog');
  });
});

describe('an artifact', () => {
  it('comes from the registry once and from the cache under GENARA_HOME after that', async () => {
    fake({ '/public/artifacts/ns-1/zod/1.0.0': artifact('genara/zod') });
    const first = await readRegistryArtifact(pin('genara/zod'));
    expect(first.manifest.id).toBe('genara/zod');
    const file = path.join(home, 'plugins', 'genara', 'zod', '1.0.0', 'artifact.json');
    expect(existsSync(file)).toBe(true);
    fake({});
    const second = await readRegistryArtifact(pin('genara/zod'));
    expect(second).toEqual(JSON.parse(readFileSync(file, 'utf8')));
    expect(seen.length).toBe(1);
  });

  it('encodes the path and the version in the route', async () => {
    fake({ '/public/artifacts/ns%201/my%2Bplugin/1.0.0-rc.1%2Bbuild': artifact('acme/my-plugin') });
    await readRegistryArtifact({ artifactId: 'ns 1/my+plugin', path: 'acme/my-plugin', version: '1.0.0-rc.1+build' });
    expect(seen.length).toBe(1);
  });

  it('refuses an answer without a manifest or a bundle', async () => {
    fake({ '/public/artifacts/ns-1/zod/1.0.0': { manifest: {} } });
    await expect(readRegistryArtifact(pin('genara/zod'))).rejects.toThrow('the artifact genara/zod@1.0.0 has no manifest or bundle');
  });
});

describe('a loaded plugin', () => {
  const nodeModules = () => {
    const dir = path.join(home, 'node_modules');
    mkdirSync(dir, { recursive: true });
    return dir;
  };

  it('runs the bundle in a stack', async () => {
    fake({ '/public/artifacts/ns-1/zod/1.0.0': artifact('genara/zod') });
    const plugin = await loadRegistryPlugin(pin('genara/zod'), { nodeModules: nodeModules() });
    expect(plugin.manifest.id).toBe('genara/zod');
    const store = new MemoryStore();
    const result = await runStack(store, { plugins: [plugin], services: [], specData: {} });
    expect(result.errors).toEqual([]);
    expect(store.read('genara-zod.txt')).toBe('ok');
    expect(existsSync(path.join(home, 'node_modules', '.cache', 'genara-plugin-run', 'node_modules'))).toBe(true);
  });

  it('resolves bare imports through the working directory by default', async () => {
    fake({ '/public/artifacts/ns-1/zod/1.0.0': artifact('genara/zod') });
    const plugin = await loadRegistryPlugin(pin('genara/zod'));
    expect(plugin.manifest.id).toBe('genara/zod');
  });

  it('refuses a manifest the SDK does not parse', async () => {
    fake({ '/public/artifacts/ns-1/zod/1.0.0': { ...artifact('genara/zod'), manifest: { id: 'genara/zod', version: '1.0.0' } } });
    await expect(loadRegistryPlugin(pin('genara/zod'), { nodeModules: nodeModules() })).rejects.toThrow('genara/zod@1.0.0:');
  });

  it('loads a stack dependencies first, each plugin once, from the pinned manifests', async () => {
    const pins = [pin('genara/app'), pin('genara/lint'), pin('genara/base')];
    fake({
      '/public/artifacts/ns-1/app/1.0.0': artifact('genara/app', { dependencies: { 'genara/base': '^1.0.0', 'genara/lint': '^1.0.0' } }),
      '/public/artifacts/ns-1/lint/1.0.0': artifact('genara/lint', { dependencies: { 'genara/base': '^1.0.0' } }),
      '/public/artifacts/ns-1/base/1.0.0': artifact('genara/base'),
    });
    const stack = await loadRegistryStack(pins, 'genara/app', { nodeModules: nodeModules() });
    expect(stack.map((plugin) => plugin.manifest.id)).toEqual(['genara/base', 'genara/lint', 'genara/app']);
  });
});

describe('the host node_modules', () => {
  it('is the nearest one above the start that holds @genara-io/plugin-sdk', () => {
    mkdirSync(path.join(home, 'node_modules', '@genara-io', 'plugin-sdk'), { recursive: true });
    mkdirSync(path.join(home, 'unit', 'node_modules', '@types'), { recursive: true });
    expect(findHostNodeModules(path.join(home, 'unit'))).toBe(path.join(home, 'node_modules'));
  });

  it("is the start's own when none above holds the SDK", () => {
    const lone = mkdtempSync(path.join(tmpdir(), 'genara-lone-'));
    try {
      expect(findHostNodeModules(lone)).toBe(path.join(lone, 'node_modules'));
    } finally {
      rmSync(lone, { recursive: true, force: true });
    }
  });

  it('defaults to the working directory', () => {
    expect(findHostNodeModules()).toBe(findHostNodeModules(process.cwd()));
  });
});

describe('a plugin from a source folder', () => {
  const writePlugin = (name: string, extra: Record<string, unknown> = {}) => {
    const dir = path.join(home, 'plugins-src', name);
    mkdirSync(path.join(dir, 'src'), { recursive: true });
    writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ ...manifest(`genara/${name}`, extra), main: 'src/apply.ts' }));
    writeFileSync(path.join(dir, 'src', 'apply.ts'), `export default { apply: async (ctx: any) => { await ctx.workspace.write('${name}.txt', 'local'); } };`);
  };

  it('loads by a pin file relative to that file, with its dependencies, and never asks the registry', async () => {
    writePlugin('base');
    writePlugin('app', { dependencies: { 'genara/base': '^1.0.0' } });
    fake({});
    const versions = { 'genara/app': 'file:plugins-src/app', 'genara/base': 'file:plugins-src/base' };
    writeFileSync(path.join(home, 'pins.json'), JSON.stringify(versions));
    const single = await loadPinnedPlugin(path.join(home, 'pins.json'), 'genara/app');
    expect(single.manifest.id).toBe('genara/app');
    const plugins = await loadRegistryStack(await resolveRegistryPins(versions, undefined, home), 'genara/app');
    expect(plugins.map((plugin) => plugin.manifest.id)).toEqual(['genara/base', 'genara/app']);
    const store = new MemoryStore();
    expect((await runStack(store, { plugins, services: [], specData: {} })).errors).toEqual([]);
    expect(store.read('app.txt')).toBe('local');
    expect(seen).toEqual([]);
  });

  it('stands next to a pinned version', async () => {
    const pins = await resolveRegistryPins({ 'genara/zod': '1.0.0', 'genara/base': 'file:base' }, [row('genara/zod')], '/repo');
    expect(pins.map((each) => each.version)).toEqual(['1.0.0', 'file:/repo/base']);
  });
});

describe('a plugin from a pin file', () => {
  it('loads the pinned version once, with the node_modules found from the pin file', async () => {
    mkdirSync(path.join(home, 'node_modules', '@genara-io', 'plugin-sdk'), { recursive: true });
    const pinsFile = path.join(home, 'pins.json');
    writeFileSync(pinsFile, JSON.stringify({ 'genara/zod': '1.0.0' }));
    fake({ '/public/catalog': [{ ...row('genara/zod'), version: '2.0.0' }], '/public/artifacts/ns-1/zod/1.0.0': artifact('genara/zod') });
    const first = await loadPinnedPlugin(pinsFile, 'genara/zod');
    const second = await loadPinnedPlugin(pinsFile, 'genara/zod');
    expect(first).toBe(second);
    expect(first.manifest.version).toBe('1.0.0');
    expect(seen.map((entry) => entry.url.replace(DEFAULT_REGISTRY_URL, ''))).toEqual(['/public/catalog', '/public/artifacts/ns-1/zod/1.0.0']);
    expect(existsSync(path.join(home, 'node_modules', '.cache', 'genara-plugin-run'))).toBe(true);
  });

  it('takes a given node_modules and names a plugin the file does not pin', async () => {
    const pinsFile = path.join(home, 'other-pins.json');
    writeFileSync(pinsFile, JSON.stringify({ 'genara/zod': '1.0.0' }));
    fake({ '/public/catalog': [row('genara/zod')], '/public/artifacts/ns-1/zod/1.0.0': artifact('genara/zod') });
    const plugin = await loadPinnedPlugin(pinsFile, 'genara/zod', { nodeModules: path.join(home, 'nm') });
    expect(plugin.manifest.id).toBe('genara/zod');
    await expect(loadPinnedPlugin(pinsFile, 'genara/none')).rejects.toThrow('plugin genara/none is not in the registry catalog');
  });
});
