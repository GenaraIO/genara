import { describe, expect, it } from 'bun:test';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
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
  accessControlAllowList: {
    'acl-1': { id: 'acl-1', createdAt: at, updatedAt: at, endpointId: 'e-1', actorType: 'SERVICE', actorRef: 'svc-web', allowed: true },
    'acl-2': { id: 'acl-2', createdAt: at, updatedAt: at, endpointId: 'e-2', actorType: 'SERVICE', actorRef: 'svc-web', allowed: false },
    'acl-3': { id: 'acl-3', createdAt: at, updatedAt: at, endpointId: 'e-2', actorType: 'ROLE', actorRef: 'order-manager', allowed: true },
    'acl-4': { id: 'acl-4', createdAt: at, updatedAt: at, endpointId: 'e-2', actorType: 'ROLE', actorRef: 'admin', allowed: true },
    'acl-5': { id: 'acl-5', createdAt: at, updatedAt: at, endpointId: 'e-1', actorType: 'ROLE', actorRef: 'viewer', allowed: false },
    'acl-6': { id: 'acl-6', createdAt: at, updatedAt: at, endpointId: 'e-1', actorType: 'AUTHENTICATED', actorRef: '*', allowed: true },
    'acl-7': { id: 'acl-7', createdAt: at, updatedAt: at, endpointId: 'e-3', actorType: 'AUTHENTICATED', actorRef: '*', allowed: false },
  },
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
    expect(doc).not.toContain('admin[');
  });

  it('leaves optional sections out when the spec has nothing for them', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(MINI_SPEC));
    const doc = store.read(DOC)!;
    expect(doc).not.toContain('## Events');
    expect(doc).not.toContain('## Who calls whom');
    expect(doc).not.toContain('## Roles');
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack());
  });
});
