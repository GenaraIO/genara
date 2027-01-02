import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { actor, assertDeterministic, connectionsOf, ep, fn, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
const manifest: PluginManifestV2 = parsed.manifest;
const at = '2026-01-01T00:00:00.000Z';

const rich = {
  ...MINI_SPEC,
  services: {
    ...MINI_SPEC.services,
    'svc-web': { id: 'svc-web', createdAt: at, updatedAt: at, name: 'storefront', description: 'Calls billing.' },
  },
  events: { 'ev-1': { id: 'ev-1', createdAt: at, updatedAt: at, name: 'InvoiceIssued', payloadDataTypeId: 'dt-invoice' } },
  endpointResponseDataTypeAssociations: {
    'r-1': { id: 'r-1', createdAt: at, updatedAt: at, httpStatusCode: 200, endpointId: 'e-1', dataTypeId: 'dt-invoice', isArray: true },
  },
  functions: { 'f-web': { id: 'f-web', createdAt: at, updatedAt: at, name: 'checkout', description: '', serviceId: 'svc-web' } },
  actors: {
    ...MINI_SPEC.actors,
    manager: { name: 'Order manager', identity: { kind: 'role', role: 'order-manager' } },
  },
  connections: connectionsOf([fn('f-web'), ep('e-1')], [actor('manager'), ep('e-2')], [actor('admin'), ep('e-2')], [actor('signed'), ep('e-1')]),
} as never;

const stack = (specData: unknown = rich): StackInput => ({
  plugins: [{ manifest, module }],
  services: [{ id: 'svc-api' }, { id: 'svc-web' }],
  spec: stubSpec(),
  specData: specData as never,
});

const DOC = 'docs/ARCHITECTURE.md';

describe('genara/spec-docs', () => {
  it('names a predefined response by its type, as a list too', async () => {
    const specData = {
      ...(rich as unknown as object),
      endpointResponseDataTypeAssociations: {
        'r-1': { id: 'r-1', createdAt: at, updatedAt: at, httpStatusCode: 200, endpointId: 'e-1', dataTypeId: 'dt-string', isArray: true },
      },
    };
    const store = new MemoryStore();
    await runStack(store, stack(specData));
    expect(store.read(DOC)).toContain('| GET | `/invoices` | — | 200 STRING[] |');
  });

  it('lists every service with its endpoints, body and responses', async () => {
    const store = new MemoryStore();
    const result = await runStack(store, stack());
    expect(result.errors).toEqual([]);

    const doc = store.read(DOC)!;
    expect(doc).toContain('# Billing — architecture');
    expect(doc).toContain('### billing-api');
    expect(doc).toContain('| GET | `/invoices` | — | 200 Invoice[] |');
    expect(doc).toContain('| POST | `/invoices` | Invoice | — |');
    expect(doc).toContain('### storefront\n\nCalls billing.\n\n_No endpoints._');
  });

  it('documents data types with their fields, and events with their payload', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const doc = store.read(DOC)!;
    expect(doc).toContain('### Invoice');
    expect(doc).toContain('| tags | STRING[] | no |');
    expect(doc).not.toContain('### STRING');
    expect(doc).toContain('| InvoiceIssued | Invoice |');
  });

  it('draws only the allowed service-to-service grants', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const doc = store.read(DOC)!;
    expect(doc).toContain('flowchart LR\n  storefront[storefront] --> billingApi[billing-api]');
    expect(doc.split('-->').length - 1).toBe(1);
  });

  it('lists the allowed roles per endpoint and draws no edge for them', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const doc = store.read(DOC)!;
    expect(doc).toContain('## Roles');
    expect(doc).toContain('| billing-api | POST | `/invoices` | `admin`, `order-manager` |');
    expect(doc).not.toContain('`viewer`');
    expect(doc).toContain('| billing-api | GET | `/invoices` | any valid token |');
    expect(doc).toContain('| billing-api | GET | `/customers/:id` | nobody (closed) |');
    await runStack(store, stack({ ...(rich as unknown as object), connections: connectionsOf([actor('world'), ep('e-3')]) }));
    expect(store.read(DOC)).toContain('| billing-api | GET | `/customers/:id` | anyone (public) |');
    expect(doc).not.toContain('admin[');
  });

  it('leaves optional sections out when the spec has nothing for them', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(MINI_SPEC));
    const doc = store.read(DOC)!;
    expect(doc).not.toContain('## Events');
    expect(doc).not.toContain('## Who calls whom');
    expect(doc).not.toContain('any valid token |');
  });

  it('describes the services of the model, not the app a workload makes of them', async () => {
    const store = new MemoryStore();
    await runStack(store, stack());
    const written: Record<string, string> = {};
    const ctx = { specData: { name: 'merged', services: {} }, modelData: rich, workspace: { write: async (path: string, text: string) => void (written[path] = text) } };
    await module.apply(ctx as never);
    expect(written[DOC]).toBe(store.read(DOC)!);
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
