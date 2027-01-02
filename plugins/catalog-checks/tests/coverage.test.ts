import { describe, expect, test } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import type { ProjectSpecification } from '@genara-io/model';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import { findOpenMethods } from '../../../packages/sync/src/open-methods';
import { listPluginIds, loadPlugin, loadStack, readManifest } from './catalog';
import { COVERAGE_SPEC, isForEveryFramework, isFramework, listMissingFrameworks, listSharedAppGaps, REQUIREMENTS, SHARED_APP_SPEC } from './coverage';

// What a framework does not write yet, by the ids of docs/PLUGIN-GUIDE.md. A new framework starts with an entry here;
// an entry goes as soon as the plugin can do it.
const KNOWN_GAPS: Record<string, string[]> = {
  'genara/fastapi': [],
  'genara/nestjs': [],
  'genara/spring-boot': [],
};

// The frameworks a plugin for every framework does not reach yet.
const KNOWN_REACH: Record<string, string[]> = {
  'genara/pgvector': ['genara/fastapi', 'genara/spring-boot'],
  'genara/swagger': ['genara/fastapi', 'genara/spring-boot'],
  'genara/valkey': ['genara/fastapi', 'genara/spring-boot'],
};

const manifests = listPluginIds().map(readManifest);
const frameworks = manifests.filter(isFramework).map(({ id }) => id);

describe('every framework plugin renders the whole model', () => {
  test('each one has a list of its gaps', () => {
    expect(Object.keys(KNOWN_GAPS).sort()).toEqual([...frameworks].sort());
  });

  const renderFiles = async (id: string, specData: ProjectSpecification) => {
    const seen = new Set<string>();
    const plugins = await loadStack(id, seen);
    // Events come from a messaging plugin: those that build on this framework go along.
    for (const manifest of manifests) if (manifest.category === 'messaging' && !listMissingFrameworks(manifest, [id]).length) plugins.push(await loadPlugin(manifest.id));
    const store = new MemoryStore();
    const services = Object.keys(specData.services).map((serviceId) => ({ id: serviceId }));
    expect((await runStack(store, { plugins, services, spec: stubSpec(), specData })).errors).toEqual([]);
    return store.list().map((path) => ({ path, text: store.read(path) ?? '' }));
  };

  test.each(frameworks)('%s: only the listed gaps', async (id) => {
    const files = await renderFiles(id, COVERAGE_SPEC);
    const gaps = REQUIREMENTS.filter(({ isMet }) => !isMet(files, readManifest(id))).map((requirement) => `${requirement.id} ${requirement.what}`);
    expect(gaps).toEqual(KNOWN_GAPS[id]!);
    // What genara pull names as still to be written: the endpoints and functions of the model, and nothing of a plugin.
    const open = findOpenMethods(files.map(({ path, text }) => ({ path, after: text, now: text })));
    // `pay_invoice` and `PayInvoice` are payInvoice too.
    const names = open.flatMap(({ added }) => added).map((name) => name.replaceAll('_', '').toLowerCase());
    expect(names.sort()).toEqual(['payinvoice', 'quoteprice', 'remindpayer', 'sendshipment']);
  });

  test.each(frameworks)('%s: the services of a workload in one app', async (id) => {
    expect(listSharedAppGaps(await renderFiles(id, SHARED_APP_SPEC))).toEqual([]);
  });
});

describe('a plugin that belongs to no language reaches every framework', () => {
  test('only the listed frameworks are missing', () => {
    const missing = manifests
      .filter((manifest) => isForEveryFramework(manifest, frameworks))
      .map((manifest) => [manifest.id, listMissingFrameworks(manifest, frameworks)] as const)
      .filter(([, ids]) => ids.length > 0);
    expect(Object.fromEntries(missing)).toEqual(KNOWN_REACH);
  });
});
