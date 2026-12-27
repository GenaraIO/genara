import { type AppUnit, effectiveAccess, eventSidesOf, HELPERS, inScope, inUnit, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';
import { ACCESS_VARIABLES, accessControlFiles, type AccessPlan, isCheckedElsewhere, planAccess } from './access-control.js';
import { buildPluginInput } from './build-plugin-input.js';
import { envExample, type EnvVariable } from './env-example.js';
import { breakCircles, type ClosingCall, listTargets } from './call-plan.js';
import { EVENT_HANDLERS, eventHandlersTs } from './event-handlers.js';
import { GITIGNORE } from './gitignore.js';
import { MAIN_TS, WORKLOAD_MAIN_TS } from './main-ts.js';
import { NEST_CLI_JSON } from './nest-cli.js';
import { ACCESS_PACKAGES, packageJson, TOKEN_PACKAGES } from './package-json.js';
import { readmeMd } from './readme.js';
import { renderDtoFiles } from './render-dto-files.js';
import { buildKafkaClient, listKeys, planCalls } from './resources/calls.js';
import { type AppPlan, planApp } from './resources/plan-app.js';
import { appModuleTs, type AppLinks, controllerTs, serviceTs } from './resources/render.js';
import { resolvePayload } from './resources/values.js';
import { buildUrlKey, needsTokens, planServiceClients, type ServiceClient, serviceClientFiles, TOKEN_VARIABLES } from './service-clients.js';
import { SCHEMA_VALIDATION_PIPE } from './schema-validation-pipe.js';
import type { PluginInput } from './template/plugin-input.js';
import { TSCONFIG_BUILD_JSON } from './tsconfig-build.js';
import { TSCONFIG_JSON } from './tsconfig.js';

// The renderer of the DTOs says with this file that a type is checked by a schema.
const PIPE_PATH = 'src/pipes/schema-validation.pipe.ts';

/** The variables of the services of an app, one entry per name. */
function collectVariables(ctx: PluginContext, unit: AppUnit): EnvVariable[] {
  const byName = new Map<string, EnvVariable>();
  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    const variable = unit.serviceIds.includes(association.serviceId) ? ctx.specData.variables?.[association.variableId] : undefined;
    if (!variable) continue;
    byName.set(variable.name, { name: variable.name, description: variable.description, kind: variable.kind, value: association.overrideValue ?? variable.value });
  }
  return [...byName.values()];
}

/** The data types of all services of an app, a file each. */
async function collectDtoFiles(ctx: PluginContext, unit: AppUnit, plugins: PluginInput, more: string[]): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const serviceId of unit.serviceIds) {
    const rendered = await renderDtoFiles(ctx, serviceId, plugins, more).catch((error: unknown) => {
      if (!unit.grouped) throw error;
      // A dangling data type of one service must not take the types of the others with it.
      ctx.log('warn', `data types of ${ctx.specData.services[serviceId]?.name} skipped: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    });
    for (const { path, content } of rendered) files.set(path, path === PIPE_PATH ? SCHEMA_VALIDATION_PIPE : content);
  }
  return new Map([...files].sort(([left], [right]) => left.localeCompare(right)));
}

/** The data types an app needs beyond those of its endpoints: of the services it calls, its functions and its events. */
function listMoreTypes(spec: PluginContext['specData'], { unit, plan, clients, links }: PlannedApp): string[] {
  const events = links.events ? [...eventSidesOf(spec)].filter(([, { senders, receivers }]) => unit.serviceIds.some((id) => senders.has(id) || receivers.has(id))) : [];
  const types = [
    ...clients.flatMap((client) => client.endpoints.flatMap(({ endpoint }) => [...Object.values(endpoint.inputs), endpoint.success?.dataType])),
    ...plan.resources.flatMap((resource) => resource.functions.flatMap(({ input, output }) => [input, output])),
    ...events.map(([id]) => resolvePayload(spec, id)),
  ];
  return [...new Set(types.flatMap((type) => (type && !type.isPredefined ? [type.id] : [])))];
}

/** The closed routes an external tool is meant to call: no token names a tool. */
function listToolRoutes(ctx: PluginContext, access: AccessPlan): string[] {
  const called = new Set(effectiveAccess(ctx.specData).toolCalls.map((call) => call.endpointId));
  return [...access].filter(([id, rule]) => rule.kind === 'closed' && called.has(id)).map(([id]) => `${ctx.specData.endpoints[id]!.method} ${ctx.specData.endpoints[id]!.path}`).sort();
}

/** One app of the project, planned before any is written: a client needs to know which other app asks for a token. */
export type PlannedApp = { unit: AppUnit; plan: AppPlan; access?: AccessPlan; clients: ServiceClient[]; links: AppLinks; closing: ClosingCall[] };

/** The apps of `units` with their routes, who may call them and what they call; `all` also holds those of other frameworks. */
export function planApps(ctx: PluginContext, units: AppUnit[], all: AppUnit[]): PlannedApp[] {
  const targets = listTargets(ctx.specData);
  const circles = breakCircles(ctx.specData, targets, ctx.plugins.has('genara/kafka'));
  const plugins = buildPluginInput(ctx);
  // Only where genara/kafka writes its service there is something to send with.
  const sends = ctx.plugins.has('genara/kafka') ? (unit: AppUnit): boolean => inScope(unit, referenceOf(ctx, 'genara/kafka')?.serviceIds) : (): boolean => false;
  const apps = units.map((unit) => {
    const plan = planApp(ctx.specData, unit, targets);
    return { unit, plan, access: planAccess(ctx, unit, plan) };
  });
  const own = new Set(units);
  const checked = new Set([...apps.filter((app) => app.access).map((app) => app.unit), ...all.filter((unit) => !own.has(unit) && isCheckedElsewhere(ctx, unit))]);
  return apps.map((app) => {
    const clients = planServiceClients(ctx.specData, app.unit, all, checked);
    const { resources } = app.plan;
    const events = sends(app.unit) ? buildKafkaClient(ctx.specData) : undefined;
    return { ...app, clients, closing: circles.closing, links: { calls: planCalls(ctx.specData, circles.targets, resources, clients, events, plugins), resources, clients, events } };
  });
}

/** The calls to a function of another app: only an endpoint has a route, so nothing can carry them. */
function listLostCalls(spec: PluginContext['specData'], { plan, links }: PlannedApp): string[] {
  const { targets, callees } = links.calls;
  const lost = plan.resources.flatMap(listKeys).flatMap((key) => (targets.get(key) ?? []).filter((target) => target.startsWith('function:') && !callees.has(target)));
  return [...new Set(lost)].flatMap((key) => {
    const entry = spec.functions?.[key.slice('function:'.length)];
    return entry ? [`"${entry.name}" of ${spec.services[entry.serviceId]?.name}`] : [];
  }).sort();
}

/** The calls of an app, or to one from an event, that have no line because they close a circle. */
function listClosingCalls(spec: PluginContext['specData'], { plan, closing }: PlannedApp): string[] {
  const own = new Set(plan.resources.flatMap(listKeys));
  const describe = (key: string): string => {
    const [kind, id] = [key.slice(0, key.indexOf(':')), key.slice(key.indexOf(':') + 1)];
    if (kind === 'event') return `event "${spec.events?.[id]?.name}"`;
    const entry = kind === 'function' ? spec.functions?.[id] : spec.endpoints[id];
    return `"${entry?.name}" of ${spec.services[entry?.serviceId ?? '']?.name}`;
  };
  return closing.filter(([caller, callee]) => own.has(caller.startsWith('event:') ? callee : caller)).map(([caller, callee]) => `${describe(caller)} -> ${describe(callee)}`).sort();
}

/** What the model leaves open about an app: the variables it does not start without, and the closed routes a tool is meant to call. */
export type AppGaps = { missing: string[]; toolRoutes: string[] };

/** One app in services/<name>: a service on its own, or the services of a workload, each in a folder of its own. */
export async function writeApp(ctx: PluginContext, app: PlannedApp, served: Set<string>): Promise<AppGaps> {
  const { unit, plan, access, clients, links } = app;
  const write = (path: string, content: string): Promise<void> => ctx.workspace.write(inUnit(unit, path), content);
  const plugins = buildPluginInput(ctx);
  const variables = collectVariables(ctx, unit);
  const hasTokens = needsTokens(clients);
  const known = new Set(variables.map((variable) => HELPERS.constant(variable.name)));
  const missing = [...(access ? ACCESS_VARIABLES : []), ...(hasTokens ? TOKEN_VARIABLES : [])].filter(({ name }) => !known.has(name));
  // Helm and Docker Compose set the addresses from the connections: they are not variables of the model.
  const addresses = [...new Map(clients.map((client) => [buildUrlKey(client.app), client.app.name]))].filter(([name]) => !known.has(name)).map(([name, app]) => ({ name, description: `The address of ${app}.` }));

  for (const [path, content] of await collectDtoFiles(ctx, unit, plugins, listMoreTypes(ctx.specData, app))) await write(path, content);
  for (const resource of plan.resources) {
    const base = `src/${resource.dir}/${resource.folder}`;
    if (resource.routes.length > 0) await write(`${base}.controller.ts`, controllerTs(ctx.specData, resource, plugins, access));
    await write(`${base}.service.ts`, serviceTs(ctx.specData, resource, plugins, links));
  }
  const modules: [string, string][] = [];
  if (access) {
    modules.push(['AccessControlModule', 'access-control/access-control.module']);
    for (const [path, content] of accessControlFiles(unit, hasTokens)) await write(path, content);
  }
  if (clients.length > 0) {
    modules.push(['ServiceClientsModule', 'service-clients/service-clients.module']);
    for (const [path, content] of serviceClientFiles(ctx.specData, unit, clients, plugins, access !== undefined)) await write(path, content);
  }
  const handlers = links.events && eventHandlersTs(ctx.specData, plan.resources, links.calls, links.events, plugins);
  if (handlers !== undefined) await write(`src/${EVENT_HANDLERS[1]}.ts`, handlers);
  await write('src/app.module.ts', appModuleTs(plan.resources, modules, handlers === undefined ? [] : [EVENT_HANDLERS]));
  await write('src/main.ts', unit.grouped ? WORKLOAD_MAIN_TS : MAIN_TS);
  await write('README.md', readmeMd(ctx, unit, plan, { access, clients, calls: links.calls, plugins, receivesEvents: handlers !== undefined }));
  await write('.env-example', envExample([...variables, ...missing, ...addresses], unit.grouped ? ['PORT', 'HOST'] : ['PORT']));
  const description = unit.grouped ? ctx.specData.description : ctx.specData.services[unit.serviceIds[0]!]?.description;
  await write('package.json', packageJson(HELPERS.kebab(unit.name), description, { ...(hasTokens ? TOKEN_PACKAGES : {}), ...(access ? ACCESS_PACKAGES : {}) }));
  await write('nest-cli.json', NEST_CLI_JSON);
  await write('.gitignore', GITIGNORE);
  await write('tsconfig.json', TSCONFIG_JSON);
  await write('tsconfig.build.json', TSCONFIG_BUILD_JSON);

  const lost = listLostCalls(ctx.specData, app);
  if (lost.length > 0) ctx.log('warn', `${unit.name}: calls ${lost.join(', ')}, which runs in another app: a function has no route, so no line stands for the call; connect an endpoint, or put both services into one workload`);
  const closing = listClosingCalls(ctx.specData, app);
  if (closing.length > 0) ctx.log('warn', `${unit.name}: no line stands for ${closing.join(', ')}: the call closes a circle that would never end; write it where a condition ends it`);
  // With genara/spire the certificate replaces the secret, and an app that checks no caller gets no token.
  const replaced = ctx.plugins.has('genara/spire') ? ['AUTH_CLIENT_SECRET', ...(access ? [] : ['AUTH_TOKEN_URL'])] : [];
  const gaps = { missing: missing.map(({ name }) => name).filter((name) => !replaced.includes(name)), toolRoutes: access ? listToolRoutes(ctx, access) : [] };
  if (!unit.grouped) return gaps;
  const foreign = plan.leaving.filter(({ caller }) => !served.has(caller)).map(({ text }) => text);
  if (foreign.length > 0) ctx.log('warn', `${unit.name}: these calls come from services this plugin does not write, which need an HTTP client of their own: ${foreign.join(', ')}`);
  const [endpoints, routes] = [plan.resources.flatMap((resource) => resource.endpoints).length, plan.resources.flatMap((resource) => resource.routes).length];
  const inside = endpoints - routes;
  ctx.log('info', `${unit.name}: ${unit.serviceIds.length} service(s) in one program, listening on PORT or 3000 and on HOST or 127.0.0.1; ${routes} route(s)${inside > 0 ? `, ${inside} endpoint(s) no connection from outside reaches are methods only` : ''}`);
  return gaps;
}
