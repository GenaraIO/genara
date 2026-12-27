import { type AppUnit, HELPERS, type PluginContext, type ResolvedDataType, type ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { type AccessPlan, describeTokens } from './access-control.js';
import { describeAccess } from './route-access.js';
import { describeClients, type ServiceClient } from './service-clients.js';
import { type AppCalls, findCallees, listKeys } from './resources/calls.js';
import { bindInput, formatBinding, PLAIN_INPUT, type ServiceFunction } from './resources/functions.js';
import type { AppPlan, PlacedResource } from './resources/plan-app.js';
import { buildRoutePath } from './template/controller.js';
import type { PluginInput } from './template/plugin-input.js';

type Spec = PluginContext['specData'];

/** The predefined types as TypeScript has them. */
export const TYPES: Record<string, string> = { STRING: 'string', NUMBER: 'number', DOUBLE: 'number', INTEGER: 'number', BOOLEAN: 'boolean', DATE: 'Date', UNKNOWN: 'unknown' };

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

/** One line: the route, the method behind it, what it answers and the description. */
function describeEndpoint(spec: Spec, resource: PlacedResource, endpoint: ResolvedEndpoint, access: AccessPlan | undefined): string {
  const path = buildRoutePath(endpoint.path);
  const route = `${endpoint.method} ${resource.prefix === '' ? path : `/${resource.prefix}${path === '/' ? '' : path}`}`;
  // Only a workload has methods without a route.
  const address = resource.routes.includes(endpoint) ? `\`${route}\`` : 'no route, no connection from outside reaches it';
  const { description } = spec.endpoints[endpoint.id]!;
  const rule = access?.get(endpoint.id);
  return `- ${address}: ${describeHandler(spec, endpoint, resource.handlers.get(endpoint)!)}${rule ? `, ${describeAccess(rule)}` : ''}${description ? `. ${description}` : ''}`;
}

/** One line: the function by its name in the model, the method, what it returns and the description. */
function describeFunction(spec: Spec, { name, method, input, output, description }: ServiceFunction, plugins: PluginInput): string {
  const fields = input && bindInput(spec, input, plugins);
  const given = input ? `${fields ? `{ ${fields.map(formatBinding).join(', ')} }` : PLAIN_INPUT}: ${typeName(input)}` : '';
  return `- function "${name}": \`${method}(${given})\` returns ${output ? `\`${typeName(output)}\`` : 'nothing'}${description ? `. ${description}` : ''}`;
}

const describeWorkload = (spec: Spec, unit: AppUnit): string => `
It is one program with these services, each in the folder of its name below \`src/\`, and its routes start with that name:

${unit.serviceIds.map((id) => spec.services[id]!).sort((left, right) => left.name.localeCompare(right.name)).map((service) => `- ${service.name}${service.description ? `: ${service.description}` : ''}`).join('\n')}
`;

const CALLS = `
A method the model connects with another one starts with a line per call. Where the caller has no value of the type a call
asks for, the argument is missing and \`bun run build\` names it. The lines are yours: move them, use what they return, or
take them out.
`;

const EVENTS = `
\`src/kafka/kafka-handlers.ts\` hands each event this app receives to the methods the model connects it with.
`;

/** What else the app has: who may call it, whom it calls, and whether events reach it. */
export type AppNotes = { access?: AccessPlan; clients: ServiceClient[]; calls: AppCalls; plugins: PluginInput; receivesEvents: boolean };

/** `README.md`: what is there, how to run it, the endpoints. */
export const readmeMd = (ctx: PluginContext, unit: AppUnit, plan: AppPlan, { access, clients, calls, plugins, receivesEvents }: AppNotes): string => {
  const spec = ctx.specData;
  const service = spec.services[unit.serviceIds[0]!]!;
  // The endpoints stand below the file their logic goes into, which names both once.
  const endpoints = plan.resources.map((resource) => {
    const lines = [...resource.endpoints.map((endpoint) => describeEndpoint(spec, resource, endpoint, access)), ...resource.functions.map((entry) => describeFunction(spec, entry, plugins))];
    return [`\`src/${resource.dir}/${resource.folder}.service.ts\``, ...(lines.length > 0 ? ['', ...lines] : [])].join('\n');
  }).join('\n\n');
  const hasCalls = plan.resources.some((resource) => listKeys(resource).some((key) => findCallees(calls, key).length > 0));
  const listens = unit.grouped
    ? '`src/main.ts` listens on `PORT` (3000 without it) and on `HOST`, which is this machine only without it.'
    : '`src/main.ts` listens on `PORT` (3020 without it), on every address.';
  return `# ${unit.grouped ? unit.name : service.name}
${unit.grouped ? describeWorkload(spec, unit) : `${service.description ?? ''}\n`}
## What is there

Routes, status codes and the checks of path, query and body are generated: an invalid or unknown field answers 400.
${listens}
Write the logic in the services listed under Endpoints: every handler already calls its method there. A method nobody has
written is empty, and \`bun run build\` names those that still owe an answer. A service takes another one in its
constructor. The other files in \`src/\` are complete, the logic needs none of them.
${hasCalls ? CALLS : ''}${receivesEvents ? EVENTS : ''}
## Run

This folder is one ${unit.grouped ? 'program' : 'service'} of the project. From the project root, the folder that holds \`services/\`:

\`\`\`sh
cd ${unit.dir}
bun install
bun run build
bun run start:prod
bun run test         # src/**/*.test.ts, with bun:test
\`\`\`

\`bun run start:dev\` runs with watch.
${access ? describeTokens(unit) : ''}${clients.length > 0 ? describeClients(unit, clients, access !== undefined) : ''}
## Endpoints

The data types are those of the model, a class each in \`src/dto/<name>.dto.ts\` with the checks.

${endpoints}
`;
};
