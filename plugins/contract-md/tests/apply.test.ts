import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module, { CONTRACT_PATH, INSTRUCTIONS, VERIFY_PATH } from '../src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

type Spec = typeof MINI_SPEC;
const stack = (specData: Spec = MINI_SPEC): StackInput => ({
  plugins: [
    { manifest: load(manifestJson), module },
  ],
  services: [{ id: 'svc-api' }],
  spec: stubSpec(),
  specData,
});

async function render(specData?: Spec): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  expect(result.errors).toEqual([]);
  return store;
}

describe('genara/contract-md', () => {
  it('writes the contract and the verify task', async () => {
    const store = await render();
    expect(store.read(CONTRACT_PATH)).toBeDefined();
    expect(store.read(VERIFY_PATH)).toContain(INSTRUCTIONS);
  });

  it('lists services, endpoints and data types of the spec', async () => {
    const text = (await render()).read(CONTRACT_PATH)!;
    expect(text).toContain('# Contract:');
    expect(text).toContain('### billing-api');
    expect(text).toContain('`POST ');
    expect(text).toContain('/invoices` (createInvoice)');
    expect(text).toContain('- **Customer**');
    expect(text).toContain('- **Invoice**');
  });

  it('names a response without a data type as no body', async () => {
    const data = structuredClone(MINI_SPEC) as Spec;
    data.endpointResponseDataTypeAssociations = { r: { id: 'r', endpointId: Object.keys(data.endpoints)[0]!, httpStatusCode: 204 } } as never;
    const text = (await render(data)).read(CONTRACT_PATH)!;
    expect(text).toContain('204 no body');
  });

  it('says it is generated and not to be edited by hand', async () => {
    const text = (await render()).read(CONTRACT_PATH)!;
    expect(text).toContain('single source of truth');
    expect(text).toContain('change the specification, not this file');
  });

  it('follows the spec: a renamed data type lands in the contract', async () => {
    const next = structuredClone(MINI_SPEC) as unknown as { dataTypes: Record<string, { name: string }> };
    next.dataTypes['dt-customer']!.name = 'Client';
    const text = (await render(next as unknown as Spec)).read(CONTRACT_PATH)!;
    expect(text).toContain('- **Client**');
    expect(text).not.toContain('- **Customer**');
  });

  it('copes with a spec that has nothing', async () => {
    const text = (await render({} as Spec)).read(CONTRACT_PATH)!;
    expect(text).toContain('# Contract: —');
    expect(text).toContain('## Services\n\n—');
  });

  it('lists enums, databases with tables, functions with their types, flows, jobs and tools', async () => {
    const next = structuredClone(MINI_SPEC) as unknown as Record<string, Record<string, unknown>>;
    next.enums = { e1: { id: 'e1', name: 'Status', members: [{ name: 'Open', value: 'OPEN' }] } };
    next.databases = { d1: { id: 'd1', name: 'main-db', description: 'The   store' } };
    next.tables = { t1: { id: 't1', databaseId: 'd1', name: 'invoice', columns: [{ name: 'id' }, { name: 'total' }] } };
    next.functions = {
      p1: { id: 'p1', serviceId: Object.keys(MINI_SPEC.services)[0], name: 'Close month', description: 'Sums up' },
      p2: { id: 'p2', serviceId: Object.keys(MINI_SPEC.services)[0], name: 'Price', description: '', inputDataTypeId: 'dt-invoice' },
    };
    next.flows = { w1: { id: 'w1', name: 'Billing run', description: 'Runs monthly', nodes: {}, edges: {} } };
    next.cronJobs = { c1: { id: 'c1', name: 'nightly', schedule: '0 3 * * *', timezone: 'UTC' } };
    next.externalTools = { x1: { id: 'x1', name: 'mailer', description: 'Sends mail' } };
    const text = (await render(next as unknown as Spec)).read(CONTRACT_PATH)!;
    expect(text).toContain('- **Status**: Open=OPEN');
    expect(text).toContain('- **main-db** — The store');
    expect(text).toContain('  - table `invoice`: id, total');
    expect(text).toContain('**Functions**');
    expect(text).toContain('- Close month: Sums up');
    expect(text).toContain('- Price (Invoice) → nothing');
    expect(text).toContain('- Billing run: Runs monthly');
    expect(text).toContain('- nightly (0 3 * * * UTC)');
    expect(text).toContain('- mailer: Sends mail');
  });

  it('tells the agent not to edit the contract', async () => {
    const text = (await render()).read(VERIFY_PATH)!;
    expect(text).toContain('Never edit `genara/CONTRACT.md`');
    expect(text).toContain('not in contract');
  });

  it('describes the services of the model, not the app a workload makes of them', async () => {
    const store = await render();
    const written: Record<string, string> = {};
    const ctx = { specData: { name: 'merged', services: {} }, modelData: MINI_SPEC, workspace: { write: async (path: string, text: string) => void (written[path] = text) } };
    await module.apply(ctx as never);
    expect(written[CONTRACT_PATH]).toBe(store.read(CONTRACT_PATH)!);
  });

  it('renders the same bytes twice', async () => {
    await assertDeterministic(stack());
  });
});
