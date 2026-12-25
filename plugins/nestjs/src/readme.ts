import { HELPERS, resolveServiceEndpoints, type PluginContext, type ResolvedDataType, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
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

/** `README.md`: what is there, how to run it, the endpoints. */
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
  const describeEndpoint = (id: string): string => {
    const endpoint = spec.endpoints[id]!;
    const own = resolved.find((each) => each.id === id);
    return [`- \`${endpoint.method} ${endpoint.path}\``, ...(own ? [`: ${describeHandler(ctx.specData, own, handlers.get(id)!)}`] : []), ...(endpoint.description ? [`. ${endpoint.description}`] : [])].join('');
  };
  const ids = Object.entries(spec.endpoints ?? {}).filter(([, endpoint]) => endpoint.serviceId === serviceId).map(([id]) => id);

  const file = HELPERS.kebab(service.name);
  // With a folder per resource the endpoints stand below the file their logic goes into, which names both once.
  const endpoints = byResource
    ? resources.map((resource) => [`\`src/${resource.folder}/${resource.folder}.service.ts\``, ...(resource.endpoints.length > 0 ? ['', ...resource.endpoints.map((endpoint) => describeEndpoint(endpoint.id))] : [])].join('\n')).join('\n\n')
    : ids.map(describeEndpoint).join('\n');
  const logic = byResource
    ? `Write the logic in the services listed under Endpoints: every handler already calls its method there. Fill the ones that throw
\`… is not implemented\`. A service takes another one in its constructor. The other files in \`src/\` are complete, the logic needs none of them.`
    : `Write the logic in \`src/${file}.service.ts\` and call it from the handlers in \`src/${file}.controller.ts\`:
\`return this.${HELPERS.camel(service.name)}.<method>(body)\`. The other files in \`src/\` are complete, the logic needs none of them.`;
  return `# ${service.name}
${service.description ?? ''}

## What is there

Routes, status codes and the checks of path, query and body are generated: an invalid or unknown field answers 400.
\`src/main.ts\` listens on \`PORT\` (3020 without it), on every address.
${logic}

## Run

This folder is one service of the project. From the project root, the folder that holds \`services/\`:

\`\`\`sh
cd ${dir}
bun install
bun run build
bun run start:prod
bun run test         # src/**/*.test.ts, with bun:test
\`\`\`

\`bun run start:dev\` runs with watch.

## Endpoints

The data types are those of the model, a class each in \`src/dto/<name>.dto.ts\` with the checks.

${endpoints}
`;
};
