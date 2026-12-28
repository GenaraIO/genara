import type { ProjectSpecification } from '@genara-io/model';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import type { StackInput } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';

const at = '2026-01-01T00:00:00.000Z';
const field = (id: string, parent: string, name: string, dataTypeId: string, description: string, extra: Record<string, unknown> = {}) => ({
  [id]: { id, name, parentDataTypeId: parent, dataTypeId, description, isRequired: false, isArray: false, createdAt: `2026-01-01T00:00:0${id.slice(-1)}.000Z`, updatedAt: at, ...extra },
});

/** The connections of a function with endpoints. */
export const connect = (functionId: string, endpointIds: string[]) =>
  Object.fromEntries(endpointIds.map((id) => [`${functionId}-${id}`, { id: `${functionId}-${id}`, projectId: 'p', from: { type: 'function', id: functionId }, to: { type: 'endpoint', id }, createdAt: at, updatedAt: at }])) as never;

/** A command line service with its own commands, one whose function calls a REST service, and that service with a nested resource. */
export const SPEC: Partial<ProjectSpecification> = {
  name: 'Tools',
  services: {
    cli: { id: 'cli', name: 'tool-cli', baseUrl: '/tool-cli', createdAt: at, updatedAt: at },
    shop: { id: 'shop', name: 'shop-cli', baseUrl: '/shop-cli', createdAt: at, updatedAt: at },
    api: { id: 'api', name: 'shop-service', baseUrl: '/shop-service', createdAt: at, updatedAt: at },
  } as never,
  functions: { calls: { id: 'calls', serviceId: 'shop', name: 'Shop as commands', createdAt: at, updatedAt: at } } as never,
  connections: connect('calls', ['e3', 'e4', 'e5', 'e6', 'e7', 'e9']),
  dataTypes: {
    packArgs: { id: 'packArgs', name: 'PackArgs', createdAt: at, updatedAt: at },
    orderBody: { id: 'orderBody', name: 'OrderBody', createdAt: at, updatedAt: at },
    orderPatch: { id: 'orderPatch', name: 'OrderPatch', createdAt: at, updatedAt: at },
  } as never,
  fields: {
    ...field('f1', 'packArgs', 'dir', 'STRING', 'Plugin directory, default .'),
    ...field('f2', 'packArgs', 'out', 'STRING', '--out: archive file'),
    ...field('f3', 'packArgs', 'level', 'INTEGER', '--level: compression level'),
    ...field('f4', 'packArgs', 'dryRun', 'BOOLEAN', '--dry-run: write nothing'),
    ...field('f7', 'packArgs', 'weights', 'INTEGER', '--weights: one per file', { isArray: true }),
    ...field('f5', 'orderBody', 'total', 'DOUBLE', 'Total amount', { isRequired: true }),
    ...field('f6', 'orderBody', 'items', 'STRING', 'Item ids', { isArray: true }),
    ...field('f8', 'packArgs', 'spec', 'STRING', '--spec <file>: the specification'),
    ...field('f9', 'orderPatch', 'paid', 'BOOLEAN', 'whether it is paid'),
  } as never,
  endpoints: {
    e1: { id: 'e1', serviceId: 'cli', name: 'genara plugin pack', method: 'POST', path: '/plugin/pack', bodyDatatypeId: 'packArgs', description: 'Builds a plugin archive.' },
    e2: { id: 'e2', serviceId: 'cli', name: 'genara run', method: 'POST', path: '/run', description: 'Pulls once.' },
    e3: { id: 'e3', serviceId: 'api', name: 'listOrders', method: 'GET', path: '/:shopId/orders' },
    e4: { id: 'e4', serviceId: 'api', name: 'createOrder', method: 'POST', path: '/:shopId/orders', bodyDatatypeId: 'orderBody' },
    e5: { id: 'e5', serviceId: 'api', name: 'getOrder', method: 'GET', path: '/:shopId/orders/:id' },
    e6: { id: 'e6', serviceId: 'api', name: 'cancelOrder', method: 'POST', path: '/:shopId/orders/:id/cancel' },
    e7: { id: 'e7', serviceId: 'api', name: 'findShops', method: 'GET', path: '/' },
    e8: { id: 'e8', serviceId: 'cli', name: 'genara plugin', method: 'POST', path: '/plugin', description: 'Lists the plugins.\nExamples:\n  tool plugin' },
    e9: { id: 'e9', serviceId: 'api', name: 'updateOrder', method: 'PATCH', path: '/:shopId/orders/:id', bodyDatatypeId: 'orderPatch' },
  } as never,
  plugins: [{ id: 'genara/commander', version: '0.2.0', configuration: { rules: {}, options: { binPrefix: '' } }, appliesTo: [{ type: 'service', id: 'cli' }, { type: 'service', id: 'shop' }] }] as never,
};

const parsed = parseManifestV2(manifestJson);
if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
export const MANIFEST = parsed.manifest;

export const stack = (specData: Partial<ProjectSpecification> = SPEC): StackInput => ({
  plugins: [{ manifest: MANIFEST, module }],
  services: [{ id: 'cli' }, { id: 'shop' }, { id: 'api' }, { id: 'srv' }, { id: 'own' }],
  specData,
});
