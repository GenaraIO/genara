import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore, type LoadedPlugin } from '@genara-io/engine';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { ProjectSpecification } from '@genara-io/model';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import pydanticManifest from 'io.genara.pydantic/plugin.json';
import pydanticModule from 'io.genara.pydantic/src/apply';
import sqlmodelManifest from 'io.genara.sqlmodel/plugin.json';
import sqlmodelModule from 'io.genara.sqlmodel/src/apply';

export const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

export const manifest = load(manifestJson);
export const pydantic = load(pydanticManifest);
export const sqlmodel = load(sqlmodelManifest);

export const plugins = (withSqlmodel = false): LoadedPlugin[] => [
  { manifest: pydantic, module: pydanticModule },
  ...(withSqlmodel ? [{ manifest: sqlmodel, module: sqlmodelModule }] : []),
  { manifest, module },
];

const at = '2026-01-01T00:00:00.000Z';
const stamps = { createdAt: at, updatedAt: at };
const mini = MINI_SPEC as unknown as Record<string, Record<string, unknown>>;

/** MINI_SPEC plus every slot, a response, a cycle, a variable, three styles and fields named like builtins. */
export const RICH_SPEC = {
  ...mini,
  dataTypes: {
    ...mini.dataTypes,
    'dt-integer': { ...stamps, id: 'dt-integer', name: 'INTEGER', isPredefined: true },
    'dt-date': { ...stamps, id: 'dt-date', name: 'DATE', isPredefined: true },
    'dt-page': { ...stamps, id: 'dt-page', name: 'PageQuery', isPredefined: false },
    'dt-trace': { ...stamps, id: 'dt-trace', name: 'TraceHeaders', isPredefined: false, declarationStyle: 'zod', declarationStylePlugin: 'genara/zod' },
    'dt-upload': { ...stamps, id: 'dt-upload', name: 'UploadForm', isPredefined: false, declarationStyle: 'dataclass' },
    'dt-node': { ...stamps, id: 'dt-node', name: 'Node', isPredefined: false },
    'dt-edge': { ...stamps, id: 'dt-edge', name: 'Edge', isPredefined: false },
    'dt-key': { ...stamps, id: 'dt-key', name: 'CustomerKey', isPredefined: false },
    'dt-line': { ...stamps, id: 'dt-line', name: 'invoice line', isPredefined: false },
  },
  fields: {
    ...mini.fields,
    'f-10': { ...stamps, id: 'f-10', name: 'page', parentDataTypeId: 'dt-page', dataTypeId: 'dt-integer', isRequired: false },
    'f-11': { ...stamps, id: 'f-11', name: 'since', parentDataTypeId: 'dt-page', dataTypeId: 'dt-date', isRequired: false },
    'f-12': { ...stamps, id: 'f-12', name: 'traceId', parentDataTypeId: 'dt-trace', dataTypeId: 'dt-string', isRequired: true },
    'f-13': { ...stamps, id: 'f-13', name: 'title', parentDataTypeId: 'dt-upload', dataTypeId: 'dt-string', isRequired: true },
    'f-14': { ...stamps, id: 'f-14', name: 'edges', parentDataTypeId: 'dt-node', dataTypeId: 'dt-edge', isRequired: true, isArray: true },
    'f-15': { ...stamps, id: 'f-15', name: 'target', parentDataTypeId: 'dt-edge', dataTypeId: 'dt-node', isRequired: true },
    'f-16': { ...stamps, id: 'f-16', name: 'class', parentDataTypeId: 'dt-edge', dataTypeId: 'dt-string', isRequired: false },
    'f-18': { ...stamps, id: 'f-18', name: 'lines', parentDataTypeId: 'dt-invoice', dataTypeId: 'dt-line', isRequired: false, isArray: true },
    'f-19': { ...stamps, id: 'f-19', name: 'text', parentDataTypeId: 'dt-line', dataTypeId: 'dt-string', isRequired: true },
    // Named like builtin types: renamed with an alias, so `note: str` below still means the builtin.
    'f-20': { ...stamps, id: 'f-20', name: 'str', parentDataTypeId: 'dt-line', dataTypeId: 'dt-string', isRequired: false },
    'f-21': { ...stamps, id: 'f-21', name: 'list', parentDataTypeId: 'dt-line', dataTypeId: 'dt-integer', isRequired: false, isArray: true },
    'f-22': { ...stamps, id: 'f-22', name: 'note', parentDataTypeId: 'dt-line', dataTypeId: 'dt-string', isRequired: true },
    'f-17': { ...stamps, id: 'f-17', name: 'customer_id', parentDataTypeId: 'dt-key', dataTypeId: 'dt-integer', isRequired: true },
  },
  services: {
    ...mini.services,
    'svc-graph': { ...stamps, id: 'svc-graph', name: 'graph-api' },
  },
  endpoints: {
    ...mini.endpoints,
    'e-4': { ...stamps, id: 'e-4', name: 'searchInvoices', description: 'Pages through "invoices".', method: 'GET', path: 'invoices/search', serviceId: 'svc-api', queryParamDatatypeId: 'dt-page', headerDatatypeId: 'dt-trace' },
    'e-5': { ...stamps, id: 'e-5', name: 'uploadInvoice', method: 'PUT', path: '/invoices/:customer-id/upload', serviceId: 'svc-api', formDatatypeId: 'dt-upload', pathParamDatatypeId: 'dt-key' },
    'e-6': { ...stamps, id: 'e-6', name: 'import', method: 'POST', path: '/graph/:body', serviceId: 'svc-graph', bodyDatatypeId: 'dt-node' },
    'e-7': { ...stamps, id: 'e-7', name: 'import', method: 'DELETE', path: '/graph', serviceId: 'svc-graph', bodyDatatypeId: 'dt-string' },
    'e-8': { ...stamps, id: 'e-8', name: '2fa', method: 'HEAD', path: '', serviceId: 'svc-graph' },
  },
  endpointResponseDataTypeAssociations: {
    'r-1': { ...stamps, id: 'r-1', endpointId: 'e-2', dataTypeId: 'dt-invoice', httpStatusCode: 201 },
    'r-2': { ...stamps, id: 'r-2', endpointId: 'e-2', dataTypeId: 'dt-customer', httpStatusCode: 404 },
    'r-3': { ...stamps, id: 'r-3', endpointId: 'e-3', dataTypeId: 'dt-customer' },
    'r-4': { ...stamps, id: 'r-4', endpointId: 'e-3', dataTypeId: 'dt-invoice', httpStatusCode: 202, isArray: true },
    'r-6': { ...stamps, id: 'r-6', endpointId: 'e-1', dataTypeId: 'dt-invoice', isArray: true },
    'r-5': { ...stamps, id: 'r-5', endpointId: 'e-7', dataTypeId: 'dt-string' },
  },
  variables: {
    'v-1': { ...stamps, id: 'v-1', name: 'databaseUrl', description: 'Where the data lives.\nPostgres only.', value: 'postgres://db/x', kind: 'plaintext' },
    'v-2': { ...stamps, id: 'v-2', name: 'apiKey', value: 'hidden', kind: 'secret' },
    'v-3': { ...stamps, id: 'v-3', name: 'greeting', value: 'hello world', kind: 'plaintext' },
  },
  variableServiceAssociations: {
    'a-1': { ...stamps, id: 'a-1', serviceId: 'svc-api', variableId: 'v-1' },
    'a-2': { ...stamps, id: 'a-2', serviceId: 'svc-api', variableId: 'v-2' },
    'a-3': { ...stamps, id: 'a-3', serviceId: 'svc-api', variableId: 'v-3', overrideValue: 'hi there' },
    'a-4': { ...stamps, id: 'a-4', serviceId: 'svc-api', variableId: 'v-missing' },
  },
} as unknown as ProjectSpecification;

export const stack = (specData: ProjectSpecification = MINI_SPEC, withSqlmodel = false): StackInput => ({
  plugins: plugins(withSqlmodel),
  services: Object.keys((specData as unknown as { services: object }).services).map((id) => ({ id })),
  spec: stubSpec(),
  specData,
});

/** The rendered tree as plain files, for the spec-importer's round trip. */
export async function renderFiles(specData: ProjectSpecification = RICH_SPEC): Promise<{ path: string; text: string }[]> {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  if (result.errors.length > 0) throw new Error(result.errors.join('\n'));
  return store.list().map((path) => ({ path, text: store.read(path) ?? '' }));
}
