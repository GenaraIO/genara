import { definePlugin, rendersService } from '@genara-io/plugin-sdk';
import { mergePythonRequirements } from '@genara-io/plugin-sdk/declaration';
import { JWT_REQUIREMENT, renderAccessControl } from './access-control';
import {
  CHECKED_REQUIREMENT,
  HEADER_REQUIREMENT,
  GITIGNORE,
  renderEnvExample,
  renderInit,
  renderMain,
  renderReadme,
  OTEL_REQUIREMENT,
  REQUIREMENT,
} from './files';
import { collectSettings, renderConfig, SETTINGS_REQUIREMENT } from './config';
import { planAppCalls, reportCalls } from './app-calls.js';
import { renderConsumers } from './consumers.js';
import { renderFunctions } from './functions.js';
import { KNOWN_FIELDS_REQUIREMENT, renderKnownFields } from './known-fields.js';
import { planRoutes, renderRouteFiles } from './routes';
import { renderSchemas } from './schemas';
import { listCallVariables, listMissingTokenKeys, namesUsers, planServiceCalls } from './service-calls.js';
import { planServiceCheck, reportGaps } from './service-check.js';
import { CALLING_REQUIREMENT, describeClients, describeVariables, HTTP_REQUIREMENT, needsTokens, OAUTH_REQUIREMENT, planClients, renderClients } from './service-clients';
import { buildTokenNames } from './route-access.js';
import { readSpec } from './spec';

export default definePlugin({
  async apply(ctx) {
    const spec = readSpec(ctx);
    const serviceId = ctx.serviceId!;
    const service = spec.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);
    // Both would write README.md, .gitignore and .env-example into the same directory.
    for (const other of ['genara/nestjs', 'genara/nestjs-service']) {
      if (rendersService(ctx, other)) {
        throw new Error(
          `service "${service.name}" is rendered by ${other} too; scope one of the two to the service it owns`,
        );
      }
    }

    // The same directory genara/pydantic writes requirements.txt into.
    const root = `services/${service.name}`;
    const manifests = ctx.plugins.all().map((info) => info.manifest);

    const requirements = `${root}/requirements.txt`;
    const check = planServiceCheck(ctx, serviceId);
    const shared = ctx.sharedApps?.[serviceId];
    const plans = planRoutes(spec, serviceId, shared);
    const clients = planClients(planServiceCalls(ctx, serviceId));
    const app = planAppCalls(ctx, spec, serviceId, plans, clients);
    const { calls, hasEvents } = app;
    const isUserNamed = check !== undefined && namesUsers(clients);
    const consumers = hasEvents ? renderConsumers(ctx.specData, calls, isUserNamed) : undefined;
    const settings = collectSettings(spec, serviceId, app.variables);
    const routes = renderRouteFiles(plans, shared, check?.routes, calls);
    const hasInput = routes.some(([, source]) => source.includes('from app.known_fields import'));
    const schemas = renderSchemas(spec, serviceId, manifests, clients.flatMap((client) => client.called), app.types);
    const hasTokens = needsTokens(clients);
    const tokenName = buildTokenNames(ctx).get(serviceId)!;
    const callVariables = listCallVariables(ctx, serviceId, clients);
    const additions = [clients.length > 0 || hasEvents ? CALLING_REQUIREMENT : check ? CHECKED_REQUIREMENT : routes.some(([, source]) => source.includes('convert_underscores')) ? HEADER_REQUIREMENT : REQUIREMENT, ...(hasInput ? [KNOWN_FIELDS_REQUIREMENT] : []), ...(check ? [JWT_REQUIREMENT] : []), ...(clients.length > 0 ? [HTTP_REQUIREMENT] : []), ...(hasTokens ? [OAUTH_REQUIREMENT] : []), OTEL_REQUIREMENT, ...(settings.length > 0 ? [SETTINGS_REQUIREMENT] : [])];
    await ctx.workspace.write(requirements, mergePythonRequirements(await ctx.workspace.read(requirements), additions));

    await ctx.workspace.write(`${root}/app/__init__.py`, renderInit(service.name));
    if (settings.length > 0) await ctx.workspace.write(`${root}/app/config.py`, renderConfig(settings));
    await ctx.workspace.write(`${root}/app/main.py`, renderMain(service.name, service.description, settings.length > 0, check !== undefined, consumers !== undefined));
    if (check) {
      await ctx.workspace.write(`${root}/app/access_control.py`, renderAccessControl(check.audience, isUserNamed));
      reportGaps(ctx, service.name, check);
    }
    if (clients.length > 0) {
      for (const [path, content] of renderClients(spec, service.name, tokenName, clients, isUserNamed)) await ctx.workspace.write(`${root}/${path}`, content);
      const unset = listMissingTokenKeys(ctx, callVariables, isUserNamed);
      if (unset.length > 0) ctx.log('warn', `${service.name}: gets its tokens for other services only with ${unset.join(', ')}, which the model does not have; add these variables to it, for the identity provider the tokens come from`);
    }
    if (hasInput) await ctx.workspace.write(`${root}/app/known_fields.py`, renderKnownFields(schemas));
    for (const [path, source] of routes) await ctx.workspace.write(`${root}/${path}`, source);
    if (calls.functions.length > 0) await ctx.workspace.write(`${root}/app/functions.py`, renderFunctions(calls));
    if (consumers !== undefined) await ctx.workspace.write(`${root}/app/consumers.py`, consumers);
    reportCalls(ctx, serviceId, app);
    await ctx.workspace.write(`${root}/app/schemas.py`, schemas);
    await ctx.workspace.write(`${root}/.env-example`, renderEnvExample(spec, serviceId, [...(check?.missing ?? []), ...describeVariables(callVariables)]));
    await ctx.workspace.write(`${root}/.gitignore`, GITIGNORE);
    await ctx.workspace.write(`${root}/README.md`, renderReadme(spec, serviceId, {
      ...(check ? { check } : {}),
      clients: clients.length > 0 ? describeClients(clients, tokenName, check !== undefined, isUserNamed) : '',
    }));
  },
});
