import { type AppUnit, effectiveAccess, HELPERS, inUnit, type PluginContext } from '@genara-io/plugin-sdk';
import { ACCESS_VARIABLES, accessControlFiles, type AccessPlan, planAccess } from './access-control.js';
import { buildPluginInput } from './build-plugin-input.js';
import { envExample, type EnvVariable } from './env-example.js';
import { GITIGNORE } from './gitignore.js';
import { MAIN_TS, WORKLOAD_MAIN_TS } from './main-ts.js';
import { NEST_CLI_JSON } from './nest-cli.js';
import { packageJson } from './package-json.js';
import { readmeMd } from './readme.js';
import { renderDtoFiles } from './render-dto-files.js';
import { planApp } from './resources/plan-app.js';
import { appModuleTs, controllerTs, serviceTs } from './resources/render.js';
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
async function collectDtoFiles(ctx: PluginContext, unit: AppUnit, plugins: PluginInput): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const serviceId of unit.serviceIds) {
    const rendered = await renderDtoFiles(ctx, serviceId, plugins).catch((error: unknown) => {
      if (!unit.grouped) throw error;
      // A dangling data type of one service must not take the types of the others with it.
      ctx.log('warn', `data types of ${ctx.specData.services[serviceId]?.name} skipped: ${error instanceof Error ? error.message : String(error)}`);
      return [];
    });
    for (const { path, content } of rendered) files.set(path, path === PIPE_PATH ? SCHEMA_VALIDATION_PIPE : content);
  }
  return new Map([...files].sort(([left], [right]) => left.localeCompare(right)));
}

/** The closed routes an external tool is meant to call: no token names a tool. */
function listToolRoutes(ctx: PluginContext, access: AccessPlan): string[] {
  const called = new Set(effectiveAccess(ctx.specData).toolCalls.map((call) => call.endpointId));
  return [...access].filter(([id, rule]) => rule.kind === 'closed' && called.has(id)).map(([id]) => `${ctx.specData.endpoints[id]!.method} ${ctx.specData.endpoints[id]!.path}`).sort();
}

/** Whether an app checks who calls, and what the model leaves open about it. */
export type AccessReport = { isChecked: boolean; isIssuerMissing: boolean; toolRoutes: string[] };

/** One app in services/<name>: a service on its own, or the services of a workload, each in a folder of its own. */
export async function writeApp(ctx: PluginContext, unit: AppUnit): Promise<AccessReport> {
  const write = (path: string, content: string): Promise<void> => ctx.workspace.write(inUnit(unit, path), content);
  const plugins = buildPluginInput(ctx);
  const plan = planApp(ctx.specData, unit);
  const access = planAccess(ctx, unit, plan);
  const variables = collectVariables(ctx, unit);
  const missing = access ? ACCESS_VARIABLES.filter(({ name }) => !variables.some((variable) => HELPERS.constant(variable.name) === name)) : [];

  for (const [path, content] of await collectDtoFiles(ctx, unit, plugins)) await write(path, content);
  for (const resource of plan.resources) {
    const base = `src/${resource.dir}/${resource.folder}`;
    if (resource.routes.length > 0) await write(`${base}.controller.ts`, controllerTs(ctx.specData, resource, plugins, access));
    await write(`${base}.service.ts`, serviceTs(ctx.specData, resource, plugins));
  }
  await write('src/app.module.ts', appModuleTs(plan.resources, access !== undefined));
  if (access) for (const [path, content] of accessControlFiles(unit)) await write(path, content);
  await write('src/main.ts', unit.grouped ? WORKLOAD_MAIN_TS : MAIN_TS);
  await write('README.md', readmeMd(ctx, unit, plan, access));
  await write('.env-example', envExample([...variables, ...missing], unit.grouped ? ['PORT', 'HOST'] : ['PORT']));
  await write('package.json', packageJson(HELPERS.kebab(unit.name), unit.grouped ? ctx.specData.description : ctx.specData.services[unit.serviceIds[0]!]?.description, access !== undefined));
  await write('nest-cli.json', NEST_CLI_JSON);
  await write('.gitignore', GITIGNORE);
  await write('tsconfig.json', TSCONFIG_JSON);
  await write('tsconfig.build.json', TSCONFIG_BUILD_JSON);

  const report = { isChecked: access !== undefined, isIssuerMissing: missing.length > 0, toolRoutes: access ? listToolRoutes(ctx, access) : [] };
  if (!unit.grouped) return report;
  if (plan.leaving.length > 0) ctx.log('warn', `${unit.name}: calls into or out of the workload need an HTTP client with a service token, which is not written yet: ${plan.leaving.join(', ')}`);
  const [endpoints, routes] = [plan.resources.flatMap((resource) => resource.endpoints).length, plan.resources.flatMap((resource) => resource.routes).length];
  const inside = endpoints - routes;
  ctx.log('info', `${unit.name}: ${unit.serviceIds.length} service(s) in one program, listening on PORT or 3000 and on HOST or 127.0.0.1; ${routes} route(s)${inside > 0 ? `, ${inside} endpoint(s) no connection from outside reaches are methods only` : ''}`);
  return report;
}
