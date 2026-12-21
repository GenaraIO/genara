import { beforeAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-export-routes-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = '';

const PLUGINS = resolve(import.meta.dir, 'fixtures/plugins');
const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('../modeling/api-call');
const { getDb } = await import('../../src/db');

type Run = { id: string; status: string; errorCode?: string };
type Page = { runs: { status: string; fileCount?: number; log: { kind: string }[] }[]; counts: { all: number; succeeded: number }; total: number };

let projectId = '';
let folder = '';

async function waitForRun(id: string): Promise<Run> {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const run = bodyOf<Run>(await call('GET', `generator/exports/${id}`));
    if (run.status !== 'running' && run.status !== 'queued') return run;
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
  throw new Error('run did not finish');
}

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Exports');
  projectId = project.id;
  folder = (await getDb().project.findUniqueOrThrow({ where: { id: projectId } })).folder_path;
  await call('POST', 'plugin/local', { path: PLUGINS });
  expect((await call('PATCH', `project/${project.slug}/plugins/genara/monorepo-base`, { enabled: true })).status).toBe(200);
});

describe('generator routes', () => {
  it('plans, runs into the folder, lists the history and reports nothing changed on the second run', async () => {
    const plan = bodyOf<{ files: { path: string; op: string }[] }>(await call('GET', `project/${projectId}/export/plan`));
    expect(plan.files.map((file) => file.path)).toContain('.gitignore');
    expect(existsSync(join(folder, '.gitignore'))).toBe(false);

    const started = await call('POST', `generator/${projectId}/export`);
    expect(started.status).toBe(202);
    const first = await waitForRun(bodyOf<{ exportId: string }>(started).exportId);
    expect(first.status).toBe('ready');
    expect(existsSync(join(folder, '.gitignore'))).toBe(true);

    const instant = await call('POST', `generator/${projectId}/export/instant`);
    expect(bodyOf<{ outputDir: string; fileCount: number }>(instant)).toEqual({ outputDir: folder, fileCount: 0 });

    const page = bodyOf<Page>(await call('GET', `generator/${projectId}/exports`, {}, 'limit=1'));
    expect(page.total).toBe(2);
    expect(page.counts).toMatchObject({ all: 2, succeeded: 2 });
    expect(page.runs).toHaveLength(1);
    expect(page.runs[0]).toMatchObject({ folder });
    expect(page.runs[0]).not.toHaveProperty('archiveExpired');
    expect(bodyOf<Run[]>(await call('GET', 'generator/exports')).length).toBe(2);
    expect(bodyOf<{ folder?: string }>(await call('GET', `generator/exports/${first.id}`)).folder).toBe(folder);
    expect((await call('GET', 'generator/exports/missing')).status).toBe(404);
  });

  it('fails a run with a code when no plugin is enabled', async () => {
    const other = await createTestProject('No Plugins');
    const run = await waitForRun(bodyOf<{ exportId: string }>(await call('POST', `generator/${other.id}/export`)).exportId);
    expect(run.status).toBe('failed');
    expect(run.errorCode).toBe('ERR_NO_PLUGIN_ENABLED');
  });

  it('previews a plugin against the demonstration spec', async () => {
    const preview = bodyOf<{ stack: { id: string; asked: boolean }[]; files: { path: string }[]; failed: string[] }>(await call('GET', 'generator/plugins/genara/monorepo-base/preview'));
    expect(preview.stack.map((entry) => `${entry.id}:${entry.asked}`)).toEqual(['genara/monorepo-base:true']);
    expect(preview.files.map((file) => file.path)).toContain('.gitignore');
    expect((await call('GET', 'generator/plugins/acme/missing/preview')).body).toMatchObject({ code: 'ERR_PLUGIN_NOT_FOUND' });
  });
});
