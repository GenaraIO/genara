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
// A token, so publish never asks for a login here; the login itself is tested with its own seams below.
process.env.GENARA_REGISTRY_TOKEN = 'test-token';

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject } = await import('../modeling/api-call');
const { getDb } = await import('../../src/db');
const { setRegistryFetch } = await import('../../src/plugins/registry');
const [{ runRenderProject }, { runPluginPack, runPluginTrust, runPublish, ensureRegistryLogin }] = await Promise.all([
  import('../../../../services/local-workspace/src/extension'),
  import('../../../../services/plugin-authoring/src/extension'),
]);

// The command bodies as the extensions run them; `genara render --project` hands over to `genara studio render-project`.
const cli = {
  genaraRender: runRenderProject,
  genaraPluginPack: runPluginPack,
  genaraPluginTrust: runPluginTrust,
  genaraPublish: runPublish,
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

  it('publishes the plugin of one folder, whatever the folder is called, through the registry fake', async () => {
    const plugin = join(dir, 'single', 'anything');
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), plugin, { recursive: true, filter: (source) => !source.includes('node_modules') });
    const posts: string[] = [];
    setRegistryFetch(async (input, init) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      posts.push(`${init?.method} ${input}`);
      return new Response(JSON.stringify({ artifactId: 'genara/monorepo-base', path: 'genara/monorepo-base', version: '1.9.0' }), { status: 201 });
    });
    const result = JSON.parse(await capture(() => cli.genaraPublish({ dir: plugin, json: true }))) as { published: string[] };
    expect(result.published).toEqual(['genara/monorepo-base@1.9.0']);
    expect(posts).toEqual(['POST https://registry.test/publish']);
  });

  it('in CI with only an identity token trades it, publishes with the publish token and ends it afterwards', async () => {
    const plugin = join(dir, 'trusted', 'base');
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), plugin, { recursive: true, filter: (source) => !source.includes('node_modules') });
    const calls: string[] = [];
    setRegistryFetch(async (input, init) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.authorization ?? 'none';
      calls.push(`${init?.method ?? 'GET'} ${input.replace('https://registry.test', '')} ${auth}`);
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      if (input.endsWith('/oidc/token')) return Response.json({ token: 'genara_pat_short', expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() }, { status: 201 });
      if (input.endsWith('/oidc/token/revoke')) return Response.json({ revoked: true });
      return Response.json({ artifactId: 'genara/monorepo-base', path: 'genara/monorepo-base', version: '1.9.0' }, { status: 201 });
    });
    const saved = process.env.GENARA_REGISTRY_TOKEN;
    delete process.env.GENARA_REGISTRY_TOKEN;
    process.env.GENARA_OIDC_TOKEN = 'ci.id.token';
    try {
      const result = JSON.parse(await capture(() => cli.genaraPublish({ dir: plugin, json: true }))) as { published: string[] };
      expect(result.published).toEqual(['genara/monorepo-base@1.9.0']);
    } finally {
      delete process.env.GENARA_OIDC_TOKEN;
      process.env.GENARA_REGISTRY_TOKEN = saved;
    }
    expect(calls).toEqual(['GET /public/catalog none', 'POST /oidc/token none', 'POST /publish Bearer genara_pat_short', 'POST /oidc/token/revoke none']);
  });

  it('stops at a folder without plugin.json and points to --scan', async () => {
    const empty = join(dir, 'no-plugin');
    mkdirSync(empty);
    const error = await cli.genaraPublish({ dir: empty }).then(() => null, (caught: unknown) => caught as { code: string; hint: string });
    expect(error?.code).toBe('usage');
    expect(error?.hint).toContain('genara publish --scan');
  });

  it('with --scan publishes every plugin below the folder, skips what genara refuses and never enters node_modules or tests', async () => {
    const root = join(dir, 'scan');
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(root, 'nested', 'base'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    mkdirSync(join(root, 'other'), { recursive: true });
    writeFileSync(join(root, 'other', 'plugin.json'), '{"manifestVersion":2,"name":"a broken plugin"}');
    mkdirSync(join(root, 'i18n', 'de'), { recursive: true });
    writeFileSync(join(root, 'i18n', 'de', 'plugin.json'), '{"title":"Plugins"}');
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(root, 'tests', 'fixtures', 'base'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(root, 'node_modules', 'copy'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    const posts: string[] = [];
    setRegistryFetch(async (input, init) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      posts.push(`${init?.method} ${input}`);
      return new Response(JSON.stringify({ artifactId: 'genara/monorepo-base', path: 'genara/monorepo-base', version: '1.9.0' }), { status: 201 });
    });
    const result = JSON.parse(await capture(() => cli.genaraPublish({ dir: root, scan: true, json: true }))) as { published: string[]; skipped: string[] };
    expect(result.published).toEqual(['genara/monorepo-base@1.9.0']);
    expect(posts).toHaveLength(1);
    expect(result.skipped).toHaveLength(1);
    expect(result.skipped[0]).toStartWith('other: ');
  });

  it('names the registry it publishes to and the code a refused version came back with', async () => {
    const catalog = join(dir, 'refused');
    cpSync(join(PLUGINS, 'io.genara.monorepo-base'), join(catalog, 'base'), { recursive: true, filter: (source) => !source.includes('node_modules') });
    setRegistryFetch(async (input) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      return new Response(JSON.stringify({ status: 400, code: 'ERR_ARTIFACT_VERSION_NOT_A_BUMP' }), { status: 400 });
    });
    const printed = await capture(() => cli.genaraPublish({ dir: catalog, scan: true }).catch(() => undefined));
    expect(printed).toContain('the registry answered 400: ERR_ARTIFACT_VERSION_NOT_A_BUMP.');
    expect(printed).toContain('registry https://registry.test');

    setRegistryFetch(async (input) => {
      if (input.endsWith('/catalog')) return new Response('[]', { status: 200 });
      return new Response(JSON.stringify({ code: 'ERR_VALIDATION', details: [{ field: 'manifest.contributes', code: 'Unrecognized key' }, {}] }), { status: 400 });
    });
    const invalid = await capture(() => cli.genaraPublish({ dir: catalog, scan: true }).catch(() => undefined));
    expect(invalid).toContain('answered 400: ERR_VALIDATION (manifest.contributes Unrecognized key).');
  });
});

describe('the login before a publish', () => {
  const never = async () => {
    throw new Error('no login expected');
  };

  it('needs nothing when a token or a login is there', async () => {
    await ensureRegistryLogin({}, { hasAuth: () => true, login: never });
  });

  it('a CI identity token counts as a login', async () => {
    const saved = process.env.GENARA_REGISTRY_TOKEN;
    delete process.env.GENARA_REGISTRY_TOKEN;
    process.env.GENARA_OIDC_TOKEN = 'ci.id.token';
    try {
      await ensureRegistryLogin({}, { interactive: false, login: never });
    } finally {
      delete process.env.GENARA_OIDC_TOKEN;
      process.env.GENARA_REGISTRY_TOKEN = saved;
    }
  });

  it('without a terminal stops with the ways to sign in, and opens no browser', async () => {
    const error = await ensureRegistryLogin({}, { hasAuth: () => false, interactive: false, login: never }).then(() => null, (caught: unknown) => caught as { code: string; hint: string });
    expect(error?.code).toBe('not_logged_in');
    expect(error?.hint).toContain('--pat <token>');
  });

  it('in a terminal runs genara login first, and stops when it does not finish', async () => {
    let logins = 0;
    const quiet = spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      await ensureRegistryLogin({}, { hasAuth: () => false, interactive: true, login: async () => (logins++, 0) });
      expect(logins).toBe(1);
      const error = await ensureRegistryLogin({}, { hasAuth: () => false, interactive: true, login: async () => 1 }).then(() => null, (caught: unknown) => caught as { code: string });
      expect(error?.code).toBe('not_logged_in');
    } finally {
      quiet.mockRestore();
    }
  });
});
