import { beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-dev-render-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { createTestProject } = await import('../modeling/api-call');
const { getDb } = await import('../../src/db');
const { setRegistryFetch } = await import('../../src/plugins/registry');
const { buildProjectSpecification } = await import('../../src/spec/export');
const { DEV_MARKER, pinDevPlugins, refuseDevOut, renderDevCommand } = await import('../../src/sync/render');
const { scanLocalPath } = await import('../../src/plugins/sources');
const { watchProjectChanges } = await import('../../src/sync/changes');

const DEV = join(dir, 'dev');
const BASE = join(DEV, 'io.genara.monorepo-base');
let specFile = '';
const none = async () => ({ sources: [], folders: [] });

beforeAll(async () => {
  setRegistryFetch(async () => new Response('{}', { status: 404 }));
  await prepareData(['genara-db']);
  const project = await createTestProject('Dev Render');
  const now = new Date();
  await getDb().pluginInstallation.create({ data: { id: 'pi-dev', project_id: project.id, plugin_id: 'genara/monorepo-base', version: '1.9.0', enabled: true, config: {}, service_ids: [], cron_job_ids: [], database_ids: [], tool_ids: [], created_at: now, updated_at: now } });
  const spec = await buildProjectSpecification(project.id);
  // The spec pins an older version than the folder holds: the plugin in development wins all the same.
  spec.plugins = (spec.plugins ?? []).map((entry) => ({ ...entry, version: '1.0.0' }));
  specFile = join(dir, 'spec.json');
  writeFileSync(specFile, JSON.stringify(spec));
  cpSync(PLUGINS, DEV, { recursive: true });
});

describe('plugin dev renders', () => {
  it('writes the output folder fresh: new files, then the changed and removed ones, and keeps it as the render', async () => {
    const out = join(dir, 'out');
    const first = await renderDevCommand({ spec: specFile, dirs: [BASE], out, localPlugins: none });
    expect(first.errors).toEqual([]);
    expect(first.created).toContain('.gitignore');
    expect(existsSync(join(out, DEV_MARKER))).toBe(true);
    expect(await renderDevCommand({ spec: specFile, dirs: [BASE], out, localPlugins: none })).toMatchObject({ ok: true, created: [], changed: [], removed: [] });
    writeFileSync(join(out, '.gitignore'), 'edited by hand\n');
    mkdirSync(join(out, 'stale'));
    writeFileSync(join(out, 'stale', 'left.txt'), 'from an older render\n');
    const third = await renderDevCommand({ spec: specFile, dirs: [BASE], out, localPlugins: none });
    expect(third).toMatchObject({ ok: true, created: [], changed: ['.gitignore'], removed: ['stale/left.txt'] });
    expect(readFileSync(join(out, '.gitignore'), 'utf8')).not.toContain('edited by hand');
    expect(existsSync(join(out, 'stale'))).toBe(false);
  });

  it('refuses a folder it did not write, and names a plugin of the folders the spec does not pin', async () => {
    const foreign = join(dir, 'foreign');
    mkdirSync(foreign);
    writeFileSync(join(foreign, 'notes.md'), 'mine\n');
    expect((await renderDevCommand({ spec: specFile, dirs: [BASE], out: foreign, localPlugins: none })).errors).toEqual([refuseDevOut(foreign)!]);
    expect(readFileSync(join(foreign, 'notes.md'), 'utf8')).toBe('mine\n');
    const both = await renderDevCommand({ spec: specFile, dirs: [DEV], out: join(dir, 'both'), localPlugins: none });
    expect(both.ok).toBe(true);
    expect(both.messages).toContain('genara/typescript is not in the specification, so it does not render; add it to the project (genara install) or to the spec file');
  });

  it('names a folder without a plugin', async () => {
    const empty = join(dir, 'empty');
    mkdirSync(empty);
    expect((await renderDevCommand({ spec: specFile, dirs: [empty], out: join(dir, 'never'), localPlugins: none })).errors[0]).toStartWith(`${empty} holds no plugin`);
  });

  it('gives a platform pin the version of the folder', () => {
    const spec = { plugins: [{ id: '0b6f3c3e-8a51-4c47-9d2a-5f4e8c1b7a20/monorepo-base', version: '1.0.0', enabled: true }, { id: 'genara/other', version: '2.0.0', enabled: true }] } as never;
    const pinned = pinDevPlugins(spec, scanLocalPath(BASE));
    expect(pinned.wanted).toEqual([{ id: 'genara/monorepo-base', version: '1.9.0' }, { id: 'genara/other', version: '2.0.0' }]);
    expect(pinned.spec.plugins?.[0]).toMatchObject({ id: '0b6f3c3e-8a51-4c47-9d2a-5f4e8c1b7a20/monorepo-base', version: '1.9.0' });
    expect(pinned.unused).toEqual([]);
  });
});

describe('the change stream of a local project', () => {
  it('ticks once per change of the fingerprint, says once that a read failed, and ends on abort', async () => {
    const answers = ['a', 'a', 'b', 'b', 'fail', 'fail', 'c'];
    let ticks = 0;
    const errors: unknown[] = [];
    const controller = new AbortController();
    const fingerprint = async () => {
      const next = answers.shift();
      if (next === undefined) {
        controller.abort();
        return 'c';
      }
      if (next === 'fail') throw new Error('locked');
      return next;
    };
    await watchProjectChanges('p-1', () => (ticks += 1), controller.signal, { pollMs: 1, fingerprint, onError: (error) => errors.push(error) });
    expect(ticks).toBe(2);
    expect(errors).toHaveLength(1);
  });
});
