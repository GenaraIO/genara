import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { readRegistryArtifact, readRegistryCatalog, readRegistryVersions } from '../../packages/core/src/plugins/registry';
import { readModelFile } from '../../services/model-editor/src/apply';
import { CatalogStandIn, formatRef, readBodies, serveCatalog, type CatalogRow, type Manifest, type PluginBody, type ReadLive } from '../catalog-registry';
import { checkPlugins, findBrokenPlugin, findWaiting, formatHeldLine, readFailure } from '../check-catalog';

const NEW_FIELD = 'invalid manifest: (root): Unrecognized key: "frameworkVersion"';

const build = (id: string, version: string, more: Partial<Manifest> = {}): Manifest => ({ id: `genara/${id}`, version, ...more });
const buildBody = (manifest: Manifest): PluginBody => ({ version: manifest.version, manifest, bundle: { formatVersion: 4, entry: 'dist/plugin.js', files: {} } });

/** A live registry with every version of its plugins, the newest first. */
function buildLive(releases: Manifest[]): ReadLive {
  const rows = new Map<string, CatalogRow>();
  for (const manifest of releases) if (!rows.has(manifest.id)) rows.set(manifest.id, { ...manifest, path: manifest.id, artifactId: manifest.id.replace('genara/', 'ns-1/') });
  return async (route) => {
    if (route === '/public/catalog') return [...rows.values()];
    const [, , , , name, version] = route.split('/');
    const own = releases.filter(({ id }) => id === `genara/${name}`);
    if (version) return own.filter((manifest) => manifest.version === version).map((manifest) => ({ packageVersion: 1, manifest, bundle: 'live' }))[0] ?? null;
    return own.length > 0 ? own.map((manifest) => ({ version: manifest.version, yanked: manifest.yanked === true })) : null;
  };
}

/** A genara that knows no frameworkVersion, takes the newest version of every dependency and checks the ranges of what is installed. */
function buildGenara(catalog: CatalogStandIn, tried: string[] = []): (id: string) => Promise<string | null> {
  return async (id) => {
    const installed = new Map<string, Manifest>();
    const add = async (wanted: string): Promise<void> => {
      if (installed.has(wanted)) return;
      const row = await catalog.pickRow(wanted);
      if (!row) throw new Error(`${wanted} is missing`);
      installed.set(wanted, row);
      for (const dependency of Object.keys(row.dependencies ?? {})) await add(dependency);
    };
    await add(id);
    tried.push([...installed.values()].map(formatRef).join(' + '));
    for (const manifest of installed.values()) if ('frameworkVersion' in manifest) return `${formatRef(manifest)}: ${NEW_FIELD}`;
    const minimum = (manifest: Manifest, dependency: string): string => manifest.dependencies![dependency]!.replace('>=', '');
    for (const manifest of installed.values())
      for (const dependency of Object.keys(manifest.dependencies ?? {}))
        if (Bun.semver.order(installed.get(dependency)!.version, minimum(manifest, dependency)) < 0) return `${manifest.id}: needs ${dependency} ${manifest.dependencies![dependency]}, stack has ${installed.get(dependency)!.version}`;
    return null;
  };
}

async function check(live: Manifest[], built: Manifest[]): Promise<{ held: Record<string, string>; tried: string[] }> {
  const catalog = await CatalogStandIn.open(buildLive(live), built.map(buildBody));
  const tried: string[] = [];
  return { held: Object.fromEntries(await checkPlugins(catalog, buildGenara(catalog, tried))), tried };
}

describe('the check before the catalog', () => {
  it('holds back the plugin with the unknown field and lets the others go', async () => {
    const { held } = await check([build('nestjs', '0.25.0'), build('sqlite', '0.9.0')], [build('nestjs', '0.25.1', { frameworkVersion: '^12.0.1' }), build('sqlite', '0.10.0')]);
    expect(held).toEqual({ 'genara/nestjs': `genara/nestjs@0.25.1: ${NEW_FIELD}` });
  });

  it('tries only versions the catalog lacks', async () => {
    expect((await check([build('zod', '1.0.0')], [build('zod', '1.0.0')])).tried).toEqual([]);
  });

  it('tries a plugin that builds on a held one with the version before, whichever comes first', async () => {
    const zod = build('zod', '1.1.0', { dependencies: { 'genara/nestjs': '>=0.25.0' } });
    const nestjs = build('nestjs', '0.25.1', { frameworkVersion: '^12.0.1' });
    for (const built of [[zod, nestjs], [nestjs, zod]]) {
      const { held, tried } = await check([build('nestjs', '0.25.0')], built);
      expect(Object.keys(held)).toEqual(['genara/nestjs']);
      expect(tried.at(-1)).toBe('genara/zod@1.1.0 + genara/nestjs@0.25.0');
    }
  });

  it('holds back a plugin that needs the new version of a held one', async () => {
    const { held } = await check([build('nestjs', '0.25.0')], [build('zod', '1.1.0', { dependencies: { 'genara/nestjs': '>=0.25.1' } }), build('nestjs', '0.25.1', { frameworkVersion: '^12.0.1' })]);
    expect(Object.keys(held).sort()).toEqual(['genara/nestjs', 'genara/zod']);
    expect(held['genara/zod']).toBe('genara/zod: needs genara/nestjs >=0.25.1, stack has 0.25.0');
  });

  it('does not blame a plugin for a broken one that is in the catalog already, and skips yanked versions', async () => {
    const live = [build('nestjs', '0.25.1', { frameworkVersion: '^12.0.1' }), build('nestjs', '0.25.0', { yanked: true }), build('nestjs', '0.24.0')];
    const { held, tried } = await check(live, [build('zod', '1.1.0', { dependencies: { 'genara/nestjs': '>=0.7.0' } })]);
    expect(held).toEqual({});
    expect(tried.at(-1)).toBe('genara/zod@1.1.0 + genara/nestjs@0.24.0');
  });

  it('lets a plugin wait whose new version the live one of a held plugin refuses, and tries what passed with it again', async () => {
    const { held, tried } = await check(
      [build('nestjs', '0.25.0'), build('prisma', '4.33.0', { extends: { 'genara/nestjs': '>=0.7.0 <0.26.0' } })],
      [build('nestjs', '0.26.0'), build('prisma', '4.34.0', { extends: { 'genara/nestjs': '>=0.7.0 <0.27.0' }, frameworkVersion: '1' }), build('zod', '1.1.0', { dependencies: { 'genara/nestjs': '>=0.25.0' } })],
    );
    expect(Object.keys(held).sort()).toEqual(['genara/nestjs', 'genara/prisma']);
    expect(held['genara/nestjs']).toContain('waits for genara/prisma');
    expect(tried.at(-1)).toBe('genara/zod@1.1.0 + genara/nestjs@0.25.0');
  });

  it('lets nothing wait for a range that did not hold before either', () => {
    const live = new Map([build('nestjs', '0.25.0'), build('prisma', '4.33.0', { extends: { 'genara/nestjs': '<0.25.0' } })].map((manifest) => [manifest.id, manifest]));
    expect(findWaiting([build('nestjs', '0.26.0')], new Map([['genara/prisma', 'broken']]), (id) => live.get(id)).size).toBe(0);
  });
});

describe('what genara says', () => {
  it('names the plugin it could not load, not the one whose render failed', () => {
    expect(findBrokenPlugin(`genara/nestjs@0.25.1: ${NEW_FIELD}`)).toEqual({ id: 'genara/nestjs', version: '0.25.1' });
    expect(findBrokenPlugin('genara/docker-compose: apply failed')).toBeNull();
  });

  it('is read from the JSON line, else from the end of stderr', () => {
    expect(readFailure({ code: 1, stderr: 'note\n{"error":{"code":"render_failed","message":"no","hint":null}}\n' })).toBe('no');
    expect(readFailure({ code: 1, stderr: 'Segmentation fault\n' })).toBe('Segmentation fault');
    expect(readFailure({ code: 139, stderr: '' })).toContain('139');
  });

  it('is one line per plugin, which starts with its folder', () => {
    const manifest = build('nestjs', '0.25.1');
    expect(formatHeldLine('nestjs', manifest, `${formatRef(manifest)}: first\n  second\n`)).toBe('nestjs genara/nestjs@0.25.1: first | second');
  });
});

describe('the catalog a genara is pointed at', () => {
  const before = { url: process.env.GENARA_REGISTRY_URL, home: process.env.GENARA_HOME, token: process.env.GENARA_REGISTRY_TOKEN };
  const dir = mkdtempSync(path.join(tmpdir(), 'check-catalog-test-'));
  const restore = (name: string, value: string | undefined): void => {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  };
  afterEach(() => {
    restore('GENARA_REGISTRY_URL', before.url);
    restore('GENARA_HOME', before.home);
    restore('GENARA_REGISTRY_TOKEN', before.token);
    rmSync(dir, { recursive: true, force: true });
  });

  it('answers the client of the command line with the built plugins on top of the live ones', async () => {
    writeFileSync(path.join(dir, 'nestjs.json'), JSON.stringify(buildBody(build('nestjs', '0.25.1'))));
    writeFileSync(path.join(dir, 'fresh.json'), JSON.stringify(buildBody(build('fresh', '0.1.0'))));
    const bodies = readBodies(dir);
    expect([...bodies.keys()]).toEqual(['fresh', 'nestjs']);
    const catalog = await CatalogStandIn.open(buildLive([build('nestjs', '0.25.0'), build('zod', '1.0.0')]), [...bodies.values()]);
    const server = serveCatalog(catalog);
    process.env.GENARA_REGISTRY_URL = server.url;
    process.env.GENARA_HOME = path.join(dir, 'home');
    delete process.env.GENARA_REGISTRY_TOKEN;
    try {
      expect((await readRegistryCatalog()).map(formatRef).sort()).toEqual(['genara/fresh@0.1.0', 'genara/nestjs@0.25.1', 'genara/zod@1.0.0']);
      expect((await readRegistryVersions('genara/nestjs')).map(({ version }) => version)).toEqual(['0.25.1', '0.25.0']);
      expect((await readRegistryArtifact('genara/nestjs', 'genara/nestjs', '0.25.1')).bundle).toMatchObject({ formatVersion: 4 });
      expect((await readRegistryArtifact('genara/fresh', 'genara/fresh', '0.1.0')).manifest.version).toBe('0.1.0');
      expect((await readRegistryArtifact('genara/zod', 'genara/zod', '1.0.0')).bundle as unknown).toBe('live');
      expect((await fetch(`${server.url}/publish`, { method: 'POST' })).status).toBe(405);
      expect((await fetch(`${server.url}/public/nothing`)).status).toBe(404);
    } finally {
      server.stop();
    }
  });

  it('needs a live catalog', async () => {
    await expect(CatalogStandIn.open(async () => null, [])).rejects.toThrow('not a list');
  });
});

it('the project every plugin renders is in the language of this genara', () => {
  expect(() => readModelFile(path.resolve(import.meta.dir, '../catalog-project.yaml'))).not.toThrow();
});
