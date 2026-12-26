import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import nestjs from '../../../../plugins/nestjs/plugin.json';
import { useDataDir } from '../use-data-dir';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-plugin-initial-'));
useDataDir(dir);
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');
process.env.GENARA_HOME = join(dir, 'home');
process.env.GENARA_REGISTRY_URL = 'https://registry.test';

const { prepareData } = await import('../../src/server/data');
const { getDb, getLocalDb } = await import('../../src/db');
const { setRegistryFetch } = await import('../../src/plugins/registry');
const { call, createTestProject, bodyOf } = await import('./api-call');

type Installation = { config: { options: Record<string, unknown> }; version: string };
const PLUGIN = 'genara/nestjs';

const optionsOf = async (slug: string, body: Record<string, unknown>) => {
  const answer = await call('PATCH', `project/${slug}/plugins/${PLUGIN}`, body);
  expect(answer.status).toBe(200);
  return bodyOf<Installation>(answer).config.options;
};

// The plugin with one more option, which only a new installation switches on.
const pluginDir = join(dir, 'plugin');
const manifest = { ...nestjs, contributes: { ...nestjs.contributes, options: [...nestjs.contributes.options, { kind: 'boolean', key: 'folders', label: 'Folders', default: false, initial: true }] } };

beforeAll(async () => {
  mkdirSync(join(pluginDir, 'src'), { recursive: true });
  writeFileSync(join(pluginDir, 'plugin.json'), JSON.stringify(manifest));
  writeFileSync(join(pluginDir, 'src', 'apply.ts'), 'export default {}');
  setRegistryFetch(async () => new Response(JSON.stringify([{ version: '0.1.0', publishedAt: '2026-01-01T00:00:00.000Z', yanked: false, deprecationNote: null }]), { status: 200 }));
  await prepareData();
  await getLocalDb().localPlugin.create({ data: { id: 'local-nestjs', path: pluginDir, kind: 'directory', plugin_id: PLUGIN, created_at: new Date() } });
});

describe('the initial value of a plugin option', () => {
  it('is stored by a new installation, unless the call names another value', async () => {
    expect(await optionsOf((await createTestProject('Fresh')).slug, { enabled: true })).toEqual({ folders: true });
    expect(await optionsOf((await createTestProject('Own')).slug, { enabled: true, config: { options: { folders: false } } })).toEqual({ folders: false });
  });

  it('never reaches an installation from before the option', async () => {
    const project = await createTestProject('Old');
    const now = new Date();
    await getDb().pluginInstallation.create({
      data: { id: 'old-nestjs', project_id: project.id, plugin_id: PLUGIN, version: '0.12.0', enabled: false, config: {}, service_ids: [], cron_job_ids: [], database_ids: [], tool_ids: [], created_at: now, updated_at: now },
    });
    expect(await optionsOf(project.slug, { enabled: true })).toEqual({});
    expect(await optionsOf(project.slug, { config: { options: { readiness: false } } })).toEqual({ readiness: false });
  });

  it('is not stored with an older version, whose upgrade would then switch it on', async () => {
    expect(await optionsOf((await createTestProject('Pinned')).slug, { enabled: true, version: '0.1.0' })).toEqual({});
  });
});
