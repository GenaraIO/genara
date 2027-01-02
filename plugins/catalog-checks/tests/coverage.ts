import type { PluginManifestV2 } from '@genara-io/plugin-sdk';
import { ACTORS, actor, connectionsOf, cron, ep, ev, fn, workloadsOf } from '@genara-io/plugin-testing';
import { type ProjectSpecification, ProjectSpecificationSchema } from '@genara-io/model';

// The requirements F1 to F12 of docs/PLUGIN-GUIDE.md, as far as a test can see them in the files a framework plugin writes.

type RenderedFile = { path: string; text: string };
export type Requirement = { id: string; what: string; isMet: (files: RenderedFile[], manifest: PluginManifestV2) => boolean };

const at = '2026-01-01T00:00:00.000Z';
const rows = <T extends object>(entries: Record<string, T>) => Object.fromEntries(Object.entries(entries).map(([id, row]) => [id, { createdAt: at, updatedAt: at, id, ...row }]));
const text = { dataTypeId: 'dt-string', isRequired: true };

/** One small project with every part of the model a framework has to know; each part has a name of its own to look for. */
export const COVERAGE_SPEC: ProjectSpecification = ProjectSpecificationSchema.parse({
  ...rows({ project: { name: 'Coverage', slug: 'coverage' } }).project,
  id: undefined,
  services: rows({ billing: { name: 'billing' }, orders: { name: 'orders' } }),
  dataTypes: rows({
    'dt-string': { name: 'STRING', isPredefined: true },
    'dt-origin': { name: 'Origin' },
    'dt-shipment': { name: 'Shipment' },
    'dt-notice': { name: 'SentNotice' },
  }),
  enums: rows({ 'en-state': { name: 'ShipmentState', kind: 'string', members: [{ name: 'transit', value: 'in-transit' }, { name: 'done', value: 'handed-over' }] } }),
  fields: rows({
    'f-weight': { ...text, name: 'parcelLabel', parentDataTypeId: 'dt-shipment', constraints: { maxLength: 4711 } },
    'f-state': { ...text, name: 'state', parentDataTypeId: 'dt-shipment', enumId: 'en-state' },
    'f-origin': { ...text, name: 'originDepot', parentDataTypeId: 'dt-origin' },
    // The model carries a copy of every inherited field, and the rules of a rule set stand on the field itself.
    'f-copy': { ...text, name: 'originDepot', parentDataTypeId: 'dt-shipment', inheritedFrom: 'dt-origin' },
    'f-notice': { ...text, name: 'noticeText', parentDataTypeId: 'dt-notice' },
  }),
  derivations: rows({ 'dv-1': { dataTypeId: 'dt-shipment', baseDataTypeId: 'dt-origin', position: 0 } }),
  events: rows({ 'ev-sent': { name: 'shipment.sent', payloadDataTypeId: 'dt-notice' } }),
  endpoints: rows({
    send: { name: 'sendShipment', method: 'POST', path: '/shipments', serviceId: 'orders', bodyDatatypeId: 'dt-shipment' },
    pay: { name: 'payInvoice', method: 'POST', path: '/payments', serviceId: 'billing' },
  }),
  functions: rows({ quote: { name: 'quotePrice', description: 'What a shipment costs.', serviceId: 'orders', inputDataTypeId: 'dt-shipment' }, remind: { name: 'remindPayer', description: 'Reminds of an open invoice.', serviceId: 'billing' } }),
  cronJobs: rows({ nightly: { name: 'nightly', schedule: '0 3 * * *' } }),
  actors: rows({ ...ACTORS, dispatcher: { name: 'Dispatcher', identity: { kind: 'role', role: 'dispatcher' } } }),
  connections: connectionsOf(
    [actor('dispatcher'), ep('send')],
    [actor('signed'), ep('pay')],
    [ep('pay'), ep('send')],
    [ep('send'), fn('quote')],
    [ep('send'), ev('ev-sent')],
    [ev('ev-sent'), fn('remind')],
    [cron('nightly'), fn('remind')],
  ),
  flows: {},
  variables: rows({ 'v-carrier': { name: 'carrierName', value: 'pigeon' }, 'v-key': { name: 'carrierKey', kind: 'secret' } }),
  variableServiceAssociations: rows({ 'a-1': { serviceId: 'orders', variableId: 'v-carrier' }, 'a-2': { serviceId: 'orders', variableId: 'v-key' } }),
  endpointResponseDataTypeAssociations: {},
});

/** The same project with both services in one app (F12). */
export const SHARED_APP_SPEC: ProjectSpecification = { ...COVERAGE_SPEC, workloads: workloadsOf([{ name: 'depot', serviceIds: ['billing', 'orders'] }]) };

// Prose for people, a path that ends in .md or in .env-example: a name that stands only there is not in the program.
const PROSE = /(?:\.md|\/\.env-example)$/;
const inCode = (service: string, ...patterns: RegExp[]) => (files: RenderedFile[]): boolean => {
  const code = files.filter(({ path }) => path.startsWith(`services/${service}/`) && !PROSE.test(path));
  return patterns.every((pattern) => code.some((file) => pattern.test(file.text)));
};

// Every pattern takes the name anywhere in a file: the languages quote, indent and call things in ways of their own.
export const REQUIREMENTS: Requirement[] = [
  { id: 'F1', what: 'a route per endpoint', isMet: inCode('orders', /\/?shipments\b/) },
  { id: 'F2', what: 'a type per data type, inherited fields too', isMet: inCode('orders', /parcelLabel/, /originDepot/) },
  { id: 'F3', what: 'the values of an enum are checked', isMet: inCode('orders', /in-transit/, /handed-over/) },
  { id: 'F4', what: 'the rules of a field are checked', isMet: inCode('orders', /\b4711\b/) },
  { id: 'F5', what: 'variables are read from the environment', isMet: inCode('orders', /CARRIER_NAME/, /CARRIER_KEY/) },
  // The name ends a text; a framework may put a word in front, as in "ROLE_dispatcher".
  { id: 'F6', what: 'who may call a route is checked', isMet: inCode('orders', /dispatcher['"]/, /billing['"]/) },
  { id: 'F7', what: 'a client per service it calls', isMet: inCode('billing', /ORDERS_URL/) },
  // quotePrice, QuotePrice and quote_price.
  { id: 'F8', what: 'a method per function', isMet: inCode('orders', /quote_?price/i) },
  { id: 'F9', what: 'events are sent and received', isMet: (files) => ['orders', 'billing'].every((service) => inCode(service, /shipment\.sent/)(files)) },
  { id: 'F10', what: 'the manifest says how to build its container', isMet: (_files, { contributes }) => contributes.runtime?.container !== undefined },
  { id: 'F11', what: 'the manifest says how to test it', isMet: (_files, { contributes }) => contributes.runtime?.toolchain !== undefined && contributes.runtime.test !== undefined },
];

/** What an app of two services lacks: it has the routes and functions of both, and the call between them needs no address. */
export const listSharedAppGaps = (files: RenderedFile[]): string[] =>
  [
    ['no folder of a member', !files.some(({ path }) => /^services\/(?:billing|orders)\//.test(path))], // the folder of either service
    ['the routes of both below their names', inCode('depot', /\bbilling\b/, /\borders\b/, /\/?payments\b/, /\/?shipments\b/)(files)],
    ['the functions of both', inCode('depot', /quote_?price/i, /remind_?payer/i)(files)],
    ['the event sent and received', inCode('depot', /shipment\.sent/)(files)],
    ['no client for a member', !inCode('depot', /ORDERS_URL|DEPOT_URL/)(files)],
  ].flatMap(([what, isMet]) => (isMet ? [] : [`F12 ${what}`]));

export const isFramework = (manifest: PluginManifestV2): boolean => manifest.contributes.runtime !== undefined;

const listTargets = (manifest: PluginManifestV2): string[] => [...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.extends ?? {})];

/** A plugin whose technology belongs to no language, such as a broker or an identity: it owes itself to every framework (T1). */
export const isForEveryFramework = (manifest: PluginManifestV2, frameworks: string[]): boolean =>
  (['messaging', 'api', 'security'].includes(manifest.category ?? '') || manifest.contributes.externalTool !== undefined) &&
  listTargets(manifest).some((id) => frameworks.includes(id));

export const listMissingFrameworks = (manifest: PluginManifestV2, frameworks: string[]): string[] => frameworks.filter((id) => !listTargets(manifest).includes(id)).sort();
