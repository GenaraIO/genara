import { definePlugin, rendersService } from '@genara-io/plugin-sdk';
import { planLinks } from './calls.js';
import { buildTypeName } from './java';
import {
  buildPackageName,
  buildServiceFolder,
  collectBoundTypes,
  collectServiceTypes,
  collectVariables,
  GITIGNORE,
  listPathEnums,
  listSettings,
  renderApplication,
  renderApplicationYaml,
  renderController,
  renderEnvExample,
  renderPom,
  renderRecord,
  type Spec,
} from './render';
import { enumFiles } from './enums';
import { renderKnownParameters } from './known-parameters';
import { renderIssuerClient, renderSecurityConfiguration } from './security';
import { buildTokenNames } from './route-access.js';
import { listCallVariables, listMissingTokenKeys, namesUsers, planServiceCalls } from './service-calls.js';
import { planServiceCheck, reportGaps } from './service-check.js';
import { buildClientDependencies, buildClientSettings, listAudiences, planClients, serviceClientFiles } from './service-clients';
import { renderSettings } from './settings';

const OTHER_FRAMEWORKS = ['genara/nestjs', 'genara/nestjs-service', 'genara/fastapi'];

export default definePlugin({
  async apply(ctx) {
    const spec = ctx.specData as unknown as Spec;
    const serviceId = ctx.serviceId!;
    const service = spec.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);
    // Two frameworks would write README.md, .gitignore and .env-example into the same directory.
    const other = OTHER_FRAMEWORKS.find((id) => rendersService(ctx, id));
    if (other !== undefined) throw new Error(`service "${service.name}" is rendered by ${other} too; scope one of the two to the service it owns`);

    const root = buildServiceFolder(service.name);
    const packageName = buildPackageName(service.name);
    const sources = `${root}/src/main/java/${packageName.replaceAll('.', '/')}`;
    const prefix = buildTypeName(service.name);
    const calls = planServiceCalls(ctx, serviceId);
    const clients = planClients(calls);
    const hasTokens = listAudiences(clients).length > 0;
    const callVariables = listCallVariables(ctx, serviceId, calls);
    const hasModels = collectServiceTypes(spec, serviceId).length > 0;
    const links = planLinks(ctx, serviceId, packageName, prefix, clients);
    const types = collectServiceTypes(spec, serviceId, new Set(calls.flatMap(({ called }) => called.map(({ id }) => id))), links.types);
    const check = planServiceCheck(ctx, serviceId);
    const isUserNamed = check !== undefined && namesUsers(calls);
    const settings = listSettings(spec, serviceId, [
      'PORT',
      'HOST',
      ...(check ? ['AUTH_ISSUER', 'AUTH_JWKS_URL'] : []),
      ...(hasTokens ? ['AUTH_TOKEN_URL', 'AUTH_CLIENT_SECRET'] : []),
      ...calls.map(({ urlKey }) => urlKey),
    ]);

    await ctx.workspace.write(`${root}/pom.xml`, renderPom(service.name, service.description, check !== undefined, clients.length > 0 ? buildClientDependencies(hasTokens) : ''));
    await ctx.workspace.write(`${sources}/${prefix}Application.java`, renderApplication(packageName, `${prefix}Application`, service.description, settings.length > 0));
    const innerIds = new Set(ctx.sharedApps?.[serviceId]?.innerEndpointIds);
    for (const { classes, calls: lines } of links.controllers) {
      const { className } = classes.controller;
      const endpointIds = new Set(Object.keys(spec.endpoints).filter(classes.has));
      await ctx.workspace.write(`${sources}/web/${className}.java`, renderController(spec, serviceId, packageName, className, hasModels, lines, { endpointIds, innerIds }));
    }
    for (const [file, source] of links.files) await ctx.workspace.write(`${sources}/${file}`, source);
    if (check) {
      await ctx.workspace.write(`${sources}/security/SecurityConfiguration.java`, renderSecurityConfiguration(spec, check.routes, packageName));
      await ctx.workspace.write(`${sources}/security/IssuerClientConfiguration.java`, renderIssuerClient(packageName));
      reportGaps(ctx, service.name, check);
    }
    if (clients.length > 0) {
      for (const [file, source] of serviceClientFiles(spec, clients, packageName, buildTokenNames(ctx).get(serviceId)!, types.length > 0, isUserNamed)) {
        await ctx.workspace.write(`${sources}/clients/${file}`, source);
      }
      // Helm and Docker Compose set the addresses from the connections: they are not variables of the model.
      const missing = listMissingTokenKeys(ctx, callVariables, isUserNamed);
      if (missing.length > 0) ctx.log('warn', `${service.name}: starts only with ${missing.join(', ')}, which the model does not have; it gets its tokens for the services it calls with them`);
    }
    const bound = collectBoundTypes(spec, serviceId);
    if (bound.size > 0) await ctx.workspace.write(`${sources}/web/KnownParameters.java`, renderKnownParameters(packageName));
    for (const dataTypeId of types) {
      await ctx.workspace.write(`${sources}/model/${buildTypeName(spec.dataTypes[dataTypeId]!.name)}.java`, renderRecord(spec, dataTypeId, packageName, bound.has(dataTypeId)));
    }
    const pathEnums = clients.flatMap(({ calls: { called } }) => called.flatMap(({ id }) => listPathEnums(spec, spec.endpoints[id]!)));
    const fields = [...Object.values(spec.fields).filter((field) => types.includes(field.parentDataTypeId)), ...pathEnums];
    const ownEndpoints = Object.values(spec.endpoints).filter((endpoint) => endpoint.serviceId === serviceId);
    const headerTypes = new Set(ownEndpoints.map((endpoint) => endpoint.headerDatatypeId));
    const boundFields = [...fields.filter((field) => bound.has(field.parentDataTypeId) || headerTypes.has(field.parentDataTypeId)), ...ownEndpoints.flatMap((endpoint) => listPathEnums(spec, endpoint))];
    for (const [file, source] of enumFiles(spec, fields, boundFields, packageName)) await ctx.workspace.write(`${sources}/enums/${file}`, source);
    if (settings.length > 0) await ctx.workspace.write(`${sources}/config/Settings.java`, renderSettings(settings, packageName));
    await ctx.workspace.write(`${root}/src/main/resources/application.yml`, renderApplicationYaml(service.name, { check, clientSettings: clients.length > 0 ? buildClientSettings(clients) : [], settings, hasSecrets: hasTokens || settings.some(({ isSecret }) => isSecret) }));
    const variables = collectVariables(spec, serviceId, [...(check?.missing ?? []), ...callVariables.map(({ key, description }) => ({ key, description }))]);
    if (variables.length > 0) await ctx.workspace.write(`${root}/.env-example`, renderEnvExample(variables));
    await ctx.workspace.write(`${root}/.gitignore`, GITIGNORE);
  },
});
