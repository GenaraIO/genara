import { afterEach, beforeAll, describe, expect, it, spyOn } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-cli-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = 'https://registry.test';

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject } = await import('../modeling/api-call');
const { getDb } = await import('../../src/db');
const { setRegistryFetch } = await import('../../src/plugins/registry');
const [{ extension: serve }, { extension: plugin }, { extension: cloud }] = await Promise.all([
  import('../../../../cli/serve/src/main'),
  import('../../../../cli/plugin/src/main'),
  import('../../../../cli/cloud/src/main'),
]);

// The command bodies as the extensions run them; `genara render --project` hands over to `genara serve render-project`.
type Extension = typeof serve;
const command = (extension: Extension, name: string) => extension.commands.find((entry) => entry.spec.name === name)!.run;
const cli = {
  genaraRender: command(serve, 'serve render-project'),
  genaraPluginPack: command(plugin, 'plugin pack'),
  genaraPluginTrust: command(plugin, 'plugin trust'),
  genaraPublish: command(cloud, 'publish'),
};

async function capture(run: () => Promise<void>): Promise<string> {
  const log = spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await run();
    return log.mock.calls.map((call) => String(call[0])).join('\n');
  } finally {
    log.mockRestore();
  }
}

let slug = '';
let folder = '';

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Cli Render');
  slug = project.slug;
  folder = (await getDb().project.findUniqueOrThrow({ where: { id: project.id } })).folder_path;
  await call('POST', 'plugin/local', { path: PLUGINS });
  await call('PATCH', `project/${slug}/plugins/genara/monorepo-base`, { enabled: true });
});

afterEach(() => setRegistryFetch(null));

describe('cli commands', () => {
  it('renders a project by slug, as text and as json, and keeps hand edits', async () => {
    const text = await capture(() => cli.genaraRender({ project: slug }));
    expect(text).toContain('written   .gitignore');
    writeFileSync(join(folder, '.gitignore'), `${readFileSync(join(folder, '.gitignore'), 'utf8')}# mine\n`);
    const json = JSON.parse(await capture(() => cli.genaraRender({ project: slug, json: true }))) as { unchanged: boolean; written: string[] };
    expect(json).toMatchObject({ warnings: [], unchanged: true, written: [] });
    expect(Object.keys(json)[0]).toBe('warnings');
    expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toContain('# mine');
    await expect(cli.genaraRender({ project: 'nope' })).rejects.toThrow('no project called nope');
  });

  it('packs a plugin and trusts the archive only on a yes', async () => {
    const out = join(dir, 'base.genara-plugin.json');
    await capture(() => cli.genaraPluginPack({ dir: join(PLUGINS, 'io.genara.monorepo-base'), out }));
    expect(existsSync(out)).toBe(true);
    await capture(() => cli.genaraPluginTrust({ archive: out, yes: true }));
    const again = JSON.parse(await capture(() => cli.genaraPluginTrust({ archive: out, json: true }))) as { alreadyTrusted: boolean };
    expect(again.alreadyTrusted).toBe(true);
  });

  it('publishes a catalog only when called, through the registry fake', async () => {
    const catalog = join(dir, 'catalog');
    mkdirSync(catalog);
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(catalog, 'io.genara.monorepo-base'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    const posts: string[] = [];
    setRegistryFetch(async (input, init) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      posts.push(`${init?.method} ${input}`);
      return new Response(JSON.stringify({ artifactId: 'genara/monorepo-base', path: 'genara/monorepo-base', version: '1.9.0' }), { status: 201 });
    });
    const result = JSON.parse(await capture(() => cli.genaraPublish({ 'catalog-dir': catalog, json: true }))) as { published: string[] };
    expect(result.published).toEqual(['genara/monorepo-base@1.9.0']);
    expect(posts).toEqual(['POST https://registry.test/publish']);
  });

  it('names the registry it publishes to and the code a refused version came back with', async () => {
    const catalog = join(dir, 'refused');
    mkdirSync(catalog);
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(catalog, 'io.genara.monorepo-base'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    setRegistryFetch(async (input) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      return new Response(JSON.stringify({ status: 400, code: 'ERR_ARTIFACT_VERSION_NOT_A_BUMP' }), { status: 400 });
    });
    const printed = await capture(() => cli.genaraPublish({ 'catalog-dir': catalog }).catch(() => undefined));
    expect(printed).toContain('to https://registry.test');
    expect(printed).toContain('Registry https://registry.test answered 400 for /publish: ERR_ARTIFACT_VERSION_NOT_A_BUMP.');

    setRegistryFetch(async (input) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      return new Response(JSON.stringify({ code: 'ERR_VALIDATION', details: [{ field: 'manifest.contributes', code: 'Unrecognized key' }, {}] }), { status: 400 });
    });
    const invalid = await capture(() => cli.genaraPublish({ 'catalog-dir': catalog }).catch(() => undefined));
    expect(invalid).toContain('/publish: ERR_VALIDATION (manifest.contributes Unrecognized key).');
  });
});
