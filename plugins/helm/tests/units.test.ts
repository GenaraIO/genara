import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { connectionsOf, ep, runStack, stubSpec, workloadsOf } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import { threeServiceSpec } from '@genara/nestjs/tests/fixture';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const manifest = load(manifestJson);

// MONEY field wanted by genara/extended-types is out of scope here: the apps are what counts.
const withGroups = (groups: { name: string; serviceIds: string[] }[], scope: string[] = []) => {
  const spec = structuredClone(threeServiceSpec());
  // web-frontend may call billing-api's createInvoice (e-1); nothing else calls between services.
  spec.connections = connectionsOf([ep('e-web'), ep('e-1')]);
  delete (spec.endpointResponseDataTypeAssociations as Record<string, unknown>)['era-4'];
  return {
    ...spec,
    workloads: workloadsOf(groups),
    plugins: [
      { id: 'genara/nestjs', version: '0.2.0', configuration: { options: {}, rules: {} } },
      { id: manifest.id, version: manifest.version, configuration: { options: {}, rules: {} }, ...(scope.length > 0 ? { appliesTo: scope.map((id) => ({ type: 'service', id })) } : {}) },
    ],
  } as never;
};

const render = async (specData: never) => {
  const store = new MemoryStore();
  const result = await runStack(store, {
    plugins: [
      { manifest: load(nestManifestJson), module: nestModule },
      { manifest, module },
    ],
    services: [],
    spec: stubSpec(),
    specData,
  });
  expect(result.errors).toEqual([]);
  return store;
};

const VALUES = 'deployment-config/app/values.yaml';

describe('genara/helm next to groups of services', () => {
  it('lets the program of a workload listen beyond loopback, or its Service reaches nothing', async () => {
    const store = await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]));
    expect(store.read('services/core/src/main.ts')).toContain("process.env.HOST || '127.0.0.1'");
    const dir = mkdtempSync(join(tmpdir(), 'helm-host-'));
    try {
      for (const path of store.list().filter((each) => each.startsWith('deployment-config/app/'))) {
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), store.read(path)!);
      }
      const settings = ['domain=example.test', 'trustDomain=example.internal', 'gateway.name=platform', 'gateway.namespace=gateway'];
      const run = Bun.spawnSync(['helm', 'template', 'app', join(dir, 'deployment-config/app'), ...settings.flatMap((each) => ['--set', each])]);
      expect(run.stderr.toString()).toBe('');
      const deployments = run.stdout.toString().split('\n---').filter((each) => each.includes('kind: Deployment'));
      const listening = deployments.filter((each) => each.includes('- name: HOST\n              value: "0.0.0.0"'));
      expect(deployments).toHaveLength(2);
      expect(listening).toHaveLength(1);
      expect(listening[0]).toContain('name: core');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);

  it('deploys every service as its own workload without groups', async () => {
    const values = (await render(withGroups([]))).read(VALUES)!;
    for (const name of ['billing-api', 'reporting', 'web-frontend']) expect(values).toContain(name);
  });

  it('deploys a group as one workload under its own name', async () => {
    const values = (await render(withGroups([{ name: 'core', serviceIds: ['svc-api', 'svc-report'] }]))).read(VALUES)!;
    expect(values).toContain('core');
    expect(values).toContain('web-frontend');
    expect(values).not.toContain('- name: billing-api');
    expect(values).not.toContain('- name: reporting');
    // The caller reaches the group under the folder of the service that serves the route.
    expect(values).toContain('app: web-frontend, path: "/billing-api/invoices"');
  });

  it('deploys the group with every service as the only workload', async () => {
    const values = (await render(withGroups([{ name: 'app', serviceIds: ['svc-api', 'svc-report', 'svc-web'] }]))).read(VALUES)!;
    expect(values).toContain('- name: app');
    expect(values).not.toContain('- name: web-frontend');
  });
});
