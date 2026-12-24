import { HELPERS, resolveDataType, resolveServiceEndpoints, type PluginContext, type ResolvedDataType, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { listResources } from './resources/resources.js';
import { buildHandlerNames } from './template/controller.js';

type Spec = PluginContext['specData'];

const TYPES: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean', DATE: 'Date', UNKNOWN: 'unknown' };

export const typeName = (type: ResolvedDataType): string => (type.isPredefined ? (TYPES[type.name.toUpperCase()] ?? 'unknown') : HELPERS.pascal(type.name));

/** The handler of an endpoint and what it answers: `createBook(body: BookInput)` answers 201 with `Book`. */
function describeHandler(spec: Spec, endpoint: ResolvedEndpoint, handler: string): string {
  const { inputs } = endpoint;
  const named = inputs.path ? [`params: ${typeName(inputs.path)}`] : endpoint.path.flatMap((segment) => ('param' in segment ? [`${segment.param}: string`] : []));
  const body = inputs.form ?? inputs.body;
  const parameters = [...named, ...(body ? [`body: ${typeName(body)}`] : []), ...(inputs.query ? [`query: ${typeName(inputs.query)}`] : [])];
  // An answer without a data type, such as 204, is in the spec only.
  const statuses = Object.values(spec.endpointResponseDataTypeAssociations ?? {}).filter((answer) => answer.endpointId === endpoint.id && answer.httpStatusCode >= 200 && answer.httpStatusCode < 300).map((answer) => answer.httpStatusCode);
  const status = statuses.length > 0 ? Math.min(...statuses) : endpoint.method === 'POST' ? 201 : 200;
  const answer = endpoint.success?.status === status ? ` with \`${typeName(endpoint.success.dataType)}${endpoint.success.isArray ? '[]' : ''}\`` : '';
  return `\`${handler}(${parameters.join(', ')})\` answers ${status}${answer}`;
}

/** The fields of every data type the endpoints name, and of those these name in turn, one line each. */
function listDataTypes(spec: Spec, endpoints: ResolvedEndpoint[]): string[] {
  const lines = new Map<string, string>();
  const visit = (type: ResolvedDataType | undefined): void => {
    if (!type || type.isPredefined || lines.has(type.id)) return;
    lines.set(type.id, '');
    const fields = type.fields.map((field) => {
      const own = resolveDataType(spec, field.dataTypeId);
      const nullable = (spec.fields?.[field.id] as { isNullable?: boolean } | undefined)?.isNullable ? ' | null' : '';
      return `${field.name}${field.isRequired ? '' : '?'}: ${own ? typeName(own) : 'string'}${field.isArray ? '[]' : ''}${nullable}`;
    });
    lines.set(type.id, `- \`${typeName(type)}\`: ${fields.length > 0 ? `\`{ ${fields.join('; ')} }\`` : 'no fields'}`);
    for (const field of type.fields) visit(resolveDataType(spec, field.dataTypeId));
  };
  for (const { inputs, success } of endpoints) for (const type of [...Object.values(inputs), success?.dataType]) visit(type);
  return [...lines.values()].sort();
}

/**
 * `README.md`, portiert aus dem eingefrorenen Template (2026-08-26) -- und dabei ABSICHTLICH
 * NICHT byte-treu.
 *
 * Der Template-Render trug zwei echte Fehler ins generierte Projekt, gemessen an MINI_SPEC
 * (269 Bytes, sha1 0acba025246f):
 *
 *   ### listInvoices
 *   GET /invoices
 *
 *   undefined,### createInvoice
 *
 * 1. `${v.description}` -- Endpunkte tragen im Spec keine Beschreibung, also stand dort wortwoertlich
 *    `undefined`.
 * 2. `${endpoints.map(...)}` interpoliert ein ARRAY; JavaScript verbindet es mit Komma, daher das
 *    `,###` mitten im Dokument.
 *   Dazu ein fuehrendes Leerzeichen in Zeile 1 (der Template-Literal begann mit `userCode(` `).
 *
 * Beides wird hier behoben statt konserviert. Der Paritaetstest vergleicht Nicht-TS-Dateien
 * byteweise, deshalb traegt er fuer diese Datei einen begruendeten ALLOWED_DIFF-Eintrag: er prueft
 * jetzt die STRUKTUR (Titel, Beschreibung, ein Abschnitt pro Endpunkt) und ausdruecklich, dass
 * weder `undefined` noch das Komma-Artefakt wieder auftauchen.
 */
export const readmeMd = (ctx: PluginContext, serviceId: string, dir: string, byResource = false): string => {
  const spec = ctx.specData as unknown as {
    services: Record<string, { name: string; description?: string }>;
    endpoints: Record<string, { name: string; method: string; path: string; description?: string; serviceId: string }>;
  };
  const service = spec.services[serviceId]!;
  const resolved = resolveServiceEndpoints(ctx.specData, serviceId);
  const resources = byResource ? listResources(ctx.specData, serviceId) : [];
  const handlers = byResource
    ? new Map(resources.flatMap((resource) => resource.endpoints.map((endpoint) => [endpoint.id, resource.handlers.get(endpoint)!] as const)))
    : new Map([...buildHandlerNames(resolved, [HELPERS.camel(service.name)])].map(([endpoint, name]) => [endpoint.id, name] as const));
  const endpoints = Object.entries(spec.endpoints ?? {})
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id, endpoint]) => {
      const own = resolved.find((each) => each.id === id);
      const parts = [`### ${endpoint.name}\n${endpoint.method} ${endpoint.path}`, ...(own ? [describeHandler(ctx.specData, own, handlers.get(id)!)] : []), ...(endpoint.description ? [endpoint.description] : [])];
      return parts.join('\n\n');
    });
  const dataTypes = listDataTypes(ctx.specData, resolved);

  const file = HELPERS.kebab(service.name);
  const logic = byResource
    ? `Write the logic in the services: every handler already calls its method there, which throws until you fill it.
A service takes another one in its constructor. The other files in \`src/\` are complete: this file says what the logic needs of them.

${resources.map((resource) => `- \`src/${resource.folder}/${resource.folder}.service.ts\`${resource.endpoints.length > 0 ? `: ${resource.endpoints.map((endpoint) => `\`${resource.handlers.get(endpoint)!}\``).join(', ')}` : ''}`).join('\n')}`
    : `Write the logic in \`src/${file}.service.ts\` and call it from the handlers in \`src/${file}.controller.ts\`:
\`return this.${HELPERS.camel(service.name)}.<method>(body)\`. The other files in \`src/\` are complete: this file says what the logic needs of them.`;
  return `# ${service.name}
${service.description ?? ''}

## What is there

Routes, status codes and the checks of path, query and body are generated: an invalid or unknown field answers 400.
${logic}

## Run

This folder is one service of the project. From the project root, the folder that holds \`services/\`:

\`\`\`sh
cd ${dir}
bun install
bun run build
bun run start:prod   # the port comes from PORT
bun run test         # src/**/*.test.ts, with bun:test
\`\`\`

\`bun run start:dev\` runs with watch.

## Endpoints

${endpoints.join('\n\n')}
${dataTypes.length > 0 ? `\n## Data types\n\nA class each in \`src/dto/<name>.dto.ts\`, with the checks of the model.\n\n${dataTypes.join('\n')}\n` : ''}`;
};
