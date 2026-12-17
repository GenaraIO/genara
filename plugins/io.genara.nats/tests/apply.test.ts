import { describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { ACCOUNTS_TEMPLATE, STREAMS_TEMPLATE } from '../src/apply';
import nestManifestJson from 'io.genara.nestjs/plugin.json';
import nestModule from 'io.genara.nestjs/src/apply';
import helmManifestJson from 'io.genara.helm/plugin.json';
import helmModule from 'io.genara.helm/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const CHART = 'deployment-config/app';

const at = { x: 0, y: 0 };
const stamps = { createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };

// MINI_SPEC's billing-api emits invoice.created from createInvoice and reads it back from listInvoices.
function cleanEvents(): ProjectSpecification {
  const spec = structuredClone(MINI_SPEC) as ProjectSpecification;
  spec.events = { 'ev-inv': { ...stamps, id: 'ev-inv', name: 'invoice.created', payloadDataTypeId: 'dt-invoice' } } as unknown as ProjectSpecification['events'];
  spec.workflows = {
    ...spec.workflows,
    'w-ev': {
      ...stamps,
      name: 'Rechnung anlegen',
      elements: {
        e: { type: 'endpoint', endpointId: 'e-2', position: at },
        v: { type: 'event', eventId: 'ev-inv', eventType: 'intermediate', position: at },
        r: { type: 'endpoint', endpointId: 'e-1', position: at },
      },
      connectors: { c1: { originId: 'e', destinationId: 'v' }, c2: { originId: 'v', destinationId: 'r' } },
    },
  } as unknown as ProjectSpecification['workflows'];
  return spec;
}

const OPTIONS = { streamLimits: ['INVOICE=720h/64Mi'] };

const stack = (specData: ProjectSpecification = cleanEvents(), helm = true): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    ...(helm ? [{ manifest: load(helmManifestJson), module: helmModule }] : []),
    { manifest: load(manifestJson), module, config: { options: OPTIONS } },
  ],
  services: Object.keys(specData.services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

function template(store: MemoryStore): { code: number; out: string } {
  const root = mkdtempSync(join(tmpdir(), 'nats-plugin-'));
  try {
    for (const path of store.list().filter((each) => each.startsWith(`${CHART}/`))) {
      const target = join(root, path.slice(CHART.length + 1));
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, store.read(path)!);
    }
    const result = Bun.spawnSync(['helm', 'template', 'x', root, '--set', 'domain=example.test', '--set', 'trustDomain=example.internal', '--show-only', 'templates/nats-accounts.yaml', '--show-only', 'templates/nats-streams.yaml'], { stderr: 'pipe', stdout: 'pipe' });
    return { code: result.exitCode, out: `${result.stdout.toString()}\n${result.stderr.toString()}` };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe('genara/nats', () => {
  it('renders accounts and streams that helm accepts, with the cluster trust domain filled in', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);
    const rendered = template(store);
    expect(rendered.code).toBe(0);
    expect(rendered.out).toContain('user: "spiffe://example.internal/ns/');
    expect(rendered.out).toContain('/sa/billing-api" } ]');
    expect(rendered.out).toContain('CONSUMER.CREATE.INVOICE.>');
    expect(rendered.out).toContain('maxAge: 720h');
  }, 30_000);

  it('writes nothing without io.genara.helm or without event arrows', async () => {
    const bare = new MemoryStore();
    await runStack(bare, stack(cleanEvents(), false));
    expect(bare.read(ACCOUNTS_TEMPLATE)).toBeNull();

    const quiet = new MemoryStore();
    await runStack(quiet, stack(structuredClone(MINI_SPEC) as ProjectSpecification));
    expect(quiet.read(STREAMS_TEMPLATE)).toBeNull();
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
