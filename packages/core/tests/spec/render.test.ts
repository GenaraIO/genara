import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { ProjectSpecification } from '@genara-io/model';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-render-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { renderProjectToFolder } = await import('../../src/spec/render');
const { getDb } = await import('../../src/db');
const { readProjectFolder } = await import('../../src/project-folder-db');
const { buildReadRoute, setRegistryFetch } = await import('../../src/plugins/registry');
const { buildProgramBundle } = await import('../../src/plugins/bundle');
const { formatSyncResult, renderCommand, syncRenderCommand, PREVIOUS_PLUGINS_HINT } = await import('../../src/sync/render');
const { buildProjectSpecification } = await import('../../src/spec/export');

let projectId = '';
let folder = '';

async function install(pluginPath: string, version: string, project = projectId): Promise<void> {
  const now = new Date();
  await getDb().pluginInstallation.create({ data: { id: `pi-${project}-${pluginPath}`, project_id: project, plugin_id: pluginPath, version, enabled: true, config: {}, service_ids: [], cron_job_ids: [], database_ids: [], tool_ids: [], created_at: now, updated_at: now } });
}

beforeAll(async () => {
  // No test reaches the real registry: it has none of the fixture plugins, and the answers would depend on the network.
  setRegistryFetch(async () => new Response('{}', { status: 404 }));
  await prepareData();
  const project = await createTestProject('Render Me');
  projectId = project.id;
  folder = await readProjectFolder(projectId);
  await install('genara/monorepo-base', '1.9.0');
});

describe('render into the project folder', () => {
  it('writes files, then reports nothing changed, and keeps a hand edit', async () => {
    const first = await renderProjectToFolder(projectId, { pluginsDir: PLUGINS });
    expect(first.errors).toEqual([]);
    expect(first.ok).toBe(true);
    expect(first.written).toContain('.gitignore');
    expect(existsSync(join(folder, '.genara', 'spec.json'))).toBe(true);
    const second = await renderProjectToFolder(projectId, { pluginsDir: PLUGINS });
    expect(second).toMatchObject({ ok: true, unchanged: true, written: [], deleted: [] });
    writeFileSync(join(folder, '.gitignore'), `${readFileSync(join(folder, '.gitignore'), 'utf8')}\n# mine\n`);
    const third = await renderProjectToFolder(projectId, { pluginsDir: PLUGINS });
    expect(third.unchanged).toBe(true);
    expect(readFileSync(join(folder, '.gitignore'), 'utf8')).toContain('# mine');
  });

  it('plans without writing and names a pinned plugin that is missing', async () => {
    await call('POST', `project/${projectId}/services`, { name: 'api' });
    const plan = await renderProjectToFolder(projectId, { pluginsDir: PLUGINS, dryRun: true });
    expect(plan.dryRun).toBe(true);
    expect(plan.diffs).toEqual([]);
    const missing = await renderProjectToFolder(projectId, { pluginsDir: join(dir, 'empty') });
    expect(bodyOf<unknown>({ body: missing.errors })).toEqual(expect.arrayContaining([expect.stringContaining('genara/monorepo-base')]));
  });

  it('reads the model fresh on every render: a change between two renders is in the second', async () => {
    await renderProjectToFolder(projectId, { pluginsDir: PLUGINS });
    const snapshot = () => readFileSync(join(folder, '.genara', 'spec.json'), 'utf8');
    expect(snapshot()).not.toContain('"loans"');
    await call('POST', `project/${projectId}/services`, { name: 'loans' });
    expect((await renderProjectToFolder(projectId, { pluginsDir: PLUGINS })).errors).toEqual([]);
    expect(snapshot()).toContain('"loans"');
  });

  it('warns about a database no connection reaches with the connections command, which works locally too', async () => {
    const database = bodyOf<{ id: string }>(await call('POST', `project/${projectId}/databases`, { name: 'sales', kind: 'relational' }));
    const result = await renderProjectToFolder(projectId, { pluginsDir: PLUGINS, dryRun: true });
    await call('DELETE', `project/${projectId}/databases/${database.id}`);
    const message = result.warnings?.find((warning) => warning.message.startsWith('database sales'))?.message ?? '';
    expect(message).toContain('genara model connect <service> sales');
    expect(message).not.toContain('save-canvas');
  });
});

const BASE = 'genara/monorepo-base';
const NEXT = join(dir, 'next');
const registryCalls: string[] = [];

// The fixture as 2.0.0 with one more ignore line; the registry fake serves only 1.9.0.
async function prepareNextVersion(): Promise<void> {
  const target = join(NEXT, 'monorepo-base');
  cpSync(join(PLUGINS, 'monorepo-base'), target, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(target, 'plugin.json'), 'utf8')) as Record<string, unknown>;
  writeFileSync(join(target, 'plugin.json'), JSON.stringify({ ...manifest, version: '2.0.0' }));
  writeFileSync(join(target, 'src/apply.ts'), readFileSync(join(target, 'src/apply.ts'), 'utf8').replace('node_modules/\n', 'node_modules/\n# next\n'));
  const old = await buildProgramBundle(join(PLUGINS, 'monorepo-base'));
  setRegistryFetch(async (input) => {
    registryCalls.push(input);
    if (input.endsWith('/1.9.0')) return new Response(JSON.stringify({ packageVersion: 1, manifest: old.manifest, bundle: old.bundle }), { status: 200 });
    return new Response('{}', { status: 404 });
  });
}

function writeSnapshot(into: string, version: string): void {
  mkdirSync(join(into, '.genara'), { recursive: true });
  writeFileSync(join(into, '.genara', 'spec.json'), JSON.stringify({ plugins: [{ id: BASE, version, enabled: true, configuration: {}, serviceIds: [] }] }));
}

describe('a spec file that is not a specification', () => {
  it('names each failing field with its path, and renders nothing', async () => {
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId))) as { services: Record<string, Record<string, unknown>> };
    const [serviceId] = Object.keys(spec.services);
    spec.services[serviceId!]!.name = 42;
    const specFile = join(dir, 'broken-spec.json');
    writeFileSync(specFile, JSON.stringify(spec));
    const into = join(dir, 'broken-into');
    // A copy: a render that went ahead would link node_modules into the fixtures.
    const plugins = join(dir, 'broken-plugins');
    cpSync(PLUGINS, plugins, { recursive: true });
    const result = await syncRenderCommand({ spec: specFile, plugins, into });
    expect(result).toMatchObject({ ok: false, written: [] });
    expect(result.errors).toEqual([`${specFile}: services.${serviceId}.name: Invalid input: expected string, received number`]);
    expect(existsSync(join(into, '.gitignore'))).toBe(false);
    writeFileSync(specFile, '{"services": ');
    expect((await syncRenderCommand({ spec: specFile, plugins, into })).errors).toEqual([expect.stringContaining(`${specFile} is no readable JSON: `)]);
  });
});

describe('render after a pin change', () => {
  let pinnedId = '';
  let pinnedFolder = '';

  beforeAll(async () => {
    await prepareNextVersion();
    const project = await createTestProject('Pin Change');
    pinnedId = project.id;
    pinnedFolder = await readProjectFolder(pinnedId);
    await install(BASE, '1.9.0', pinnedId);
  });

  afterAll(() => setRegistryFetch(null));

  it('names the old plugin version and the way by hand when it cannot be loaded', async () => {
    writeSnapshot(pinnedFolder, '0.0.1');
    const result = await renderProjectToFolder(pinnedId, { pluginsDir: PLUGINS });
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([expect.stringContaining(`previous render: ${BASE}@0.0.1: `)]);
    expect(result.errors[0]).toEndWith(PREVIOUS_PLUGINS_HINT);
  });

  it('renders the old snapshot with the old version from the registry, not the local one, and keeps a hand edit', async () => {
    rmSync(join(pinnedFolder, '.genara'), { recursive: true });
    registryCalls.length = 0;
    expect((await renderProjectToFolder(pinnedId, { pluginsDir: PLUGINS })).errors).toEqual([]);
    expect(registryCalls).toEqual([]);
    writeFileSync(join(pinnedFolder, '.gitignore'), `${readFileSync(join(pinnedFolder, '.gitignore'), 'utf8')}# mine\n`);
    await getDb().pluginInstallation.update({ where: { id: `pi-${pinnedId}-${BASE}` }, data: { version: '2.0.0' } });
    const result = await renderProjectToFolder(pinnedId, { pluginsDir: NEXT });
    expect(result.errors).toEqual([]);
    expect(result).toMatchObject({ ok: true, pluginSources: { [BASE]: 'local' } });
    expect(result.merged).toContain('.gitignore');
    // Only the request for the old version: a path that ends in /1.9.0.
    expect(registryCalls).toEqual([expect.stringMatching(/\/1\.9\.0$/)]);
    const text = readFileSync(join(pinnedFolder, '.gitignore'), 'utf8');
    expect(text).toContain('# next');
    expect(text).toContain('# mine');
  });

  it('does the same for a spec file synced into a folder', async () => {
    const into = join(dir, 'synced');
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(pinnedId))) as { plugins: { version: string }[] };
    const specFile = join(dir, 'spec.json');
    writeFileSync(specFile, JSON.stringify({ ...spec, plugins: spec.plugins.map((entry) => ({ ...entry, version: '1.9.0' })) }));
    // A copy: the sync links node_modules into the plugins directory it is given.
    const old = join(dir, 'old');
    cpSync(PLUGINS, old, { recursive: true });
    expect((await syncRenderCommand({ spec: specFile, plugins: old, into })).errors).toEqual([]);
    writeFileSync(specFile, JSON.stringify(spec));
    const result = await syncRenderCommand({ spec: specFile, plugins: NEXT, into });
    expect(result.errors).toEqual([]);
    expect(readFileSync(join(into, '.gitignore'), 'utf8')).toContain('# next');
    // A .rej an earlier sync left keeps the folder in conflict, though nothing new clashed.
    writeFileSync(join(into, '.gitignore.rej'), '-a\n+b\n');
    const open = await syncRenderCommand({ spec: specFile, plugins: NEXT, into });
    expect(open).toMatchObject({ ok: false, conflicts: ['.gitignore'] });
    rmSync(join(into, '.gitignore.rej'));
    writeSnapshot(into, '0.0.1');
    const missing = await syncRenderCommand({ spec: specFile, plugins: NEXT, into });
    expect(missing.errors).toEqual([expect.stringContaining(`previous render: ${BASE}@0.0.1: `)]);
  });

  it('keeps hand edits in a spec file render into a folder: merged where they do not clash, a .rej where they do', async () => {
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(pinnedId))) as { plugins: { version: string }[] };
    const specFile = join(dir, 'hand-spec.json');
    const old = join(dir, 'hand-old');
    cpSync(PLUGINS, old, { recursive: true });
    const pinTo = (version: string) => writeFileSync(specFile, JSON.stringify({ ...spec, plugins: spec.plugins.map((entry) => ({ ...entry, version })) }));
    for (const [into, edit] of [
      [join(dir, 'hand-merge'), (text: string) => `${text}# mine\n`],
      // A line changed or added by hand beside one the render adds is no clash; the lines around it replaced by hand are.
      [join(dir, 'hand-beside-merge'), (text: string) => text.replace('node_modules/\n', 'node_modules/ # mine\n')],
      [join(dir, 'hand-added-merge'), (text: string) => text.replace('node_modules/\n', 'node_modules/\n# mine\n')],
      [join(dir, 'hand-clash'), (text: string) => text.replace('node_modules/\n\n# build output\n', '# mine\n')],
    ] as const) {
      pinTo('1.9.0');
      expect((await syncRenderCommand({ spec: specFile, plugins: old, into })).errors).toEqual([]);
      writeFileSync(join(into, '.gitignore'), edit(readFileSync(join(into, '.gitignore'), 'utf8')));
      pinTo('2.0.0');
      const result = await syncRenderCommand({ spec: specFile, plugins: NEXT, into });
      const text = readFileSync(join(into, '.gitignore'), 'utf8');
      expect(text).toContain('# mine');
      if (into.endsWith('merge')) expect(result).toMatchObject({ ok: true, merged: ['.gitignore'] });
      if (into.endsWith('merge')) expect(text).toContain('# next');
      if (into.endsWith('clash')) expect(result).toMatchObject({ ok: false, conflicts: ['.gitignore'] });
      if (into.endsWith('clash')) expect(existsSync(join(into, '.gitignore.rej'))).toBe(true);
    }
  });

  it('reads a spec file fresh on every render: an edit between two renders is in the second', async () => {
    const into = join(dir, 'reread');
    const spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId))) as { name: string };
    const specFile = join(dir, 'reread-spec.json');
    const plugins = join(dir, 'reread-plugins');
    cpSync(PLUGINS, plugins, { recursive: true });
    writeFileSync(specFile, JSON.stringify(spec));
    expect((await syncRenderCommand({ spec: specFile, plugins, into })).errors).toEqual([]);
    writeFileSync(specFile, JSON.stringify({ ...spec, name: 'Renamed In The File' }));
    expect((await syncRenderCommand({ spec: specFile, plugins, into })).errors).toEqual([]);
    expect(readFileSync(join(into, '.genara', 'spec.json'), 'utf8')).toContain('"Renamed In The File"');
  });
});

describe('a spec file render without --plugins', () => {
  const LOCAL = join(dir, 'local-plugins');
  const OWN = join(dir, 'own-plugins');
  const NAMESPACE = '0b6f3c3e-8a51-4c47-9d2a-5f4e8c1b7a20';
  let rowId = '';
  let spec: { plugins: { id: string; version: string }[] } & Record<string, unknown>;

  const writeSpec = (name: string, plugins: { id: string; version: string }[]): string => {
    const file = join(dir, `${name}.json`);
    writeFileSync(file, JSON.stringify({ ...spec, plugins: plugins.map((entry) => ({ ...spec.plugins[0], ...entry })) }));
    return file;
  };

  beforeAll(async () => {
    cpSync(PLUGINS, LOCAL, { recursive: true });
    rowId = bodyOf<{ id: string }>(await call('POST', 'local/plugins', { path: LOCAL })).id;
    // The same plugin and version, rendering one more line: a render with it shows that --plugins was taken.
    cpSync(PLUGINS, OWN, { recursive: true });
    const apply = join(OWN, 'monorepo-base', 'src/apply.ts');
    writeFileSync(apply, readFileSync(apply, 'utf8').replace('node_modules/\n', 'node_modules/\n# from --plugins\n'));
    spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId)));
    process.env.GENARA_REGISTRY_URL = 'https://registry.test';
    setRegistryFetch(async () => new Response('{}', { status: 404 }));
  });

  afterAll(async () => {
    await call('DELETE', `local/plugins/${rowId}`);
    delete process.env.GENARA_REGISTRY_URL;
    setRegistryFetch(null);
  });

  it('takes the plugins registered locally, into a folder and into an empty one', async () => {
    const specFile = writeSpec('local-spec', [{ id: BASE, version: '1.9.0' }]);
    const into = join(dir, 'local-into');
    const result = await syncRenderCommand({ spec: specFile, into });
    expect(result.errors).toEqual([]);
    expect(readFileSync(join(into, '.gitignore'), 'utf8')).toContain('node_modules/');
    expect(readFileSync(join(into, '.gitignore'), 'utf8')).not.toContain('# from --plugins');
    const out = join(dir, 'local-out');
    const rendered = await renderCommand({ spec: specFile, out });
    expect(rendered).toMatchObject({ ok: true, errors: [] });
    expect(existsSync(join(out, '.gitignore'))).toBe(true);
  });

  it('takes the local plugin of the same name for a platform pin <namespace id>/<name>, and says so', async () => {
    const result = await syncRenderCommand({ spec: writeSpec('platform-spec', [{ id: `${NAMESPACE}/monorepo-base`, version: '1.9.0' }]), into: join(dir, 'platform-into') });
    expect(result.errors).toEqual([]);
    expect(result.hints).toContain(`the platform's pins took the plugins of the same name: ${BASE}`);
    expect(existsSync(join(dir, 'platform-into', '.gitignore'))).toBe(true);
  });

  it('names a plugin it cannot find, and where it looked: the local folders and the registry', async () => {
    const specFile = writeSpec('unknown-spec', [{ id: 'genara/nowhere', version: '1.0.0' }]);
    const into = join(dir, 'unknown-into');
    expect((await syncRenderCommand({ spec: specFile, into })).errors).toEqual([
      `genara/nowhere@1.0.0: not found; local: no local plugin has this id (looked in ${LOCAL}); registry: Registry https://registry.test answered 404 for ${buildReadRoute('/artifacts/genara/nowhere/1.0.0')}.`,
    ]);
    process.env.GENARA_REGISTRY_URL = '';
    try {
      expect((await renderCommand({ spec: specFile, out: join(dir, 'unknown-out') })).errors).toEqual([
        `genara/nowhere@1.0.0: not found; local: no local plugin has this id (looked in ${LOCAL}); registry: the registry is switched off (GENARA_REGISTRY_URL is empty)`,
      ]);
      expect((await syncRenderCommand({ spec: writeSpec('other-version-spec', [{ id: BASE, version: '3.0.0' }]), into })).errors).toEqual([
        `${BASE}@3.0.0: not found; local: the local plugin at ${join(LOCAL, 'monorepo-base')} is version 1.9.0; registry: the registry is switched off (GENARA_REGISTRY_URL is empty)`,
      ]);
    } finally {
      process.env.GENARA_REGISTRY_URL = 'https://registry.test';
    }
    expect(existsSync(join(into, '.gitignore'))).toBe(false);
  });

  it('takes --plugins over the local plugins when it is given', async () => {
    const into = join(dir, 'own-into');
    expect((await syncRenderCommand({ spec: writeSpec('own-spec', [{ id: BASE, version: '1.9.0' }]), plugins: OWN, into })).errors).toEqual([]);
    expect(readFileSync(join(into, '.gitignore'), 'utf8')).toContain('# from --plugins');
  });
});

describe('the summary of a render', () => {
  it('counts created, updated and unchanged files, per plugin, in the result and as the closing lines', async () => {
    const project = await createTestProject('Summed Up');
    await install(BASE, '1.9.0', project.id);
    const root = await readProjectFolder(project.id);
    const first = await renderProjectToFolder(project.id, { pluginsDir: PLUGINS });
    expect(first.summary).toEqual({ created: 2, updated: 0, deleted: 0, merged: 0, conflicts: 0, unchanged: 0, plugins: { [BASE]: { files: 2, changed: 2 } } });
    expect(formatSyncResult(first).slice(-2)).toEqual(['summary: 2 created, 0 updated, 0 deleted, 0 merged, 0 conflict(s), 0 unchanged', `plugins: ${BASE} 2 file(s), 2 changed`]);
    writeFileSync(join(root, '.gitignore'), 'mine\n');
    const plan = await renderProjectToFolder(project.id, { pluginsDir: PLUGINS, dryRun: true });
    expect(plan.summary).toMatchObject({ created: 0, unchanged: 2 });
    expect(formatSyncResult(plan).at(-2)).toStartWith('summary (--plan, nothing written): ');
    rmSync(join(root, '.editorconfig'));
    const again = await renderProjectToFolder(project.id, { pluginsDir: PLUGINS });
    expect(again.summary).toEqual({ created: 0, updated: 0, deleted: 0, merged: 0, conflicts: 0, unchanged: 2, plugins: { [BASE]: { files: 2, changed: 0 } } });
  });
});

describe('formatSyncResult', () => {
  const result = { ok: true, written: ['a.ts'], deleted: ['b.ts'], merged: [], conflicts: [], logs: {}, errors: [], serviceIds: [] };

  it('says what a run did', () => {
    expect(formatSyncResult(result)).toEqual(['  written   a.ts', '  deleted   b.ts', '2 changed']);
  });

  it('says what --plan would do, and that it wrote nothing', () => {
    expect(formatSyncResult({ ...result, dryRun: true })).toEqual(['  would write      a.ts', '  would delete     b.ts', '2 would change; nothing written (--plan)']);
  });
});

describe('what plugins append on a sync (migrations), as the platform does', () => {
  const LOG = 'genara/service-log';
  const plugins = join(dir, 'append-plugins');
  const into = join(dir, 'append-into');
  let spec: ProjectSpecification;

  const writeSpec = (name: string, value: ProjectSpecification, pins: string[]): string => {
    const file = join(dir, `${name}.json`);
    const pin = (spec.plugins as unknown as Record<string, unknown>[])[0]!;
    writeFileSync(file, JSON.stringify({ ...value, plugins: pins.map((id) => ({ ...pin, id, version: id === LOG ? '1.0.0' : '1.9.0' })) }));
    return file;
  };
  const withService = (value: ProjectSpecification, name: string): ProjectSpecification => {
    const [id, service] = Object.entries(value.services)[0]!;
    return { ...value, services: { ...value.services, [`${id.slice(0, -4)}beef`]: { ...service, id: `${id.slice(0, -4)}beef`, name } } } as ProjectSpecification;
  };
  const steps = (): string[] => (existsSync(join(into, 'log')) ? readdirSync(join(into, 'log')).sort() : []);

  beforeAll(async () => {
    cpSync(PLUGINS, plugins, { recursive: true });
    cpSync(resolve(import.meta.dir, 'fixtures/transition-plugins'), plugins, { recursive: true });
    spec = JSON.parse(JSON.stringify(await buildProjectSpecification(projectId))) as ProjectSpecification;
  });

  it('starts a folder rendered before it had any with the first step, then one per change, never twice', async () => {
    expect((await syncRenderCommand({ spec: writeSpec('append-1', spec, [BASE]), plugins, into })).errors).toEqual([]);
    expect(steps()).toEqual([]);
    const names = Object.values(spec.services).map((service) => service.name).sort().join(', ');
    const first = await syncRenderCommand({ spec: writeSpec('append-2', spec, [BASE, LOG]), plugins, into });
    expect(first.errors).toEqual([]);
    expect(first.written).toContain('log/0_init/step.txt');
    expect(first.summary?.created).toBeGreaterThanOrEqual(1);
    expect(readFileSync(join(into, 'log/0_init/step.txt'), 'utf8')).toBe(`init: ${names}\n`);
    const started = Date.now();
    const second = await syncRenderCommand({ spec: writeSpec('append-3', withService(spec, 'billing'), [BASE, LOG]), plugins, into });
    expect(second.errors).toEqual([]);
    const step = steps().find((name) => name.endsWith('_billing'))!;
    expect(second.written).toContain(`log/${step}/step.txt`);
    // Named by the time of the sync, not the spec's updatedAt, which a model edit leaves as it is.
    expect(Number(step.slice(0, 14))).toBeGreaterThanOrEqual(Number(new Date(started - 1000).toISOString().replace(/\D/g, '').slice(0, 14)));
    const again = await syncRenderCommand({ spec: writeSpec('append-3', withService(spec, 'billing'), [BASE, LOG]), plugins, into });
    expect(again.written).toEqual([]);
    expect(steps()).toEqual(['0_init', step]);
  });

  it('fails without writing when a transition fails, and an empty folder render gets the first step', async () => {
    const failed = await syncRenderCommand({ spec: writeSpec('append-boom', withService(spec, 'boom'), [BASE, LOG]), plugins, into });
    expect(failed.ok).toBe(false);
    expect(failed.errors.join('\n')).toContain('service-log refuses a service named boom');
    expect(readFileSync(join(into, 'services.txt'), 'utf8')).not.toContain('boom');
    const out = join(dir, 'append-out');
    const rendered = await renderCommand({ spec: writeSpec('append-out', spec, [BASE, LOG]), plugins, out });
    expect(rendered.errors).toEqual([]);
    expect(existsSync(join(out, 'log/0_init/step.txt'))).toBe(true);
    expect(existsSync(join(out, 'services.txt'))).toBe(true);
  });
});
