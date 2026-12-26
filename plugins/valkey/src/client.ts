import { applyModuleRegistration, buildAppUnits, buildGraph, inScope, inUnit, type PluginContext, referenceOf, selectTools } from '@genara-io/plugin-sdk';
import { IOREDIS_VERSION, buildClientService, buildDefaultUrl, buildEnvKey, buildFileName, buildPasswordKey, toPascal } from './client-files.js';

const VALKEY = 'genara/valkey';

/** For every NestJS app whose services draw an arrow into a Valkey tool: an ioredis client per tool, registered in the app module. */
export async function writeClients(ctx: PluginContext): Promise<void> {
  const own = referenceOf(ctx, VALKEY);
  // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
  const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
  const valkeys = new Set(selectTools(ctx.specData, VALKEY).map((tool) => tool.name));
  const edges = buildGraph(ctx).toolEdges;
  const names = new Map(Object.values(ctx.specData.services ?? {}).map((service) => [service.id!, service.name]));
  for (const unit of buildAppUnits(ctx)) {
    if (!inScope(unit, scope)) continue;
    const members = new Set(unit.serviceIds.map((id) => names.get(id)));
    // The arrows the services of this app draw into a Valkey tool, whole tool or its resp port; any other endpoint is not Valkey's.
    const tools = [
      ...new Set(
        edges
          .filter((edge) => edge.fromKind === 'service' && members.has(edge.from) && edge.toKind === 'tool' && valkeys.has(edge.to) && (edge.endpointKey === undefined || edge.endpointKey === 'resp'))
          .map((edge) => edge.to),
      ),
    ].sort();
    if (tools.length === 0) continue;

    // The app is the identity at the tool: the user name is the app's name.
    for (const tool of tools) await ctx.workspace.write(inUnit(unit, `src/${buildFileName(tool)}.ts`), buildClientService(tool, unit.name));

    const modulePath = inUnit(unit, 'src/app.module.ts');
    const source = await ctx.workspace.read(modulePath);
    if (source === null) throw new Error(`genara/nestjs left no ${modulePath} to register into`);
    const result = applyModuleRegistration(
      { path: modulePath, source },
      'providers',
      tools.map((tool) => ({ symbol: `${toPascal(tool)}ValkeyService`, from: `./${buildFileName(tool)}` })),
    );
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== source) await ctx.workspace.write(modulePath, result.source);

    // genara/nestjs rewrites package.json every run; the merge has to follow every run.
    await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { ioredis: IOREDIS_VERSION } });

    const envPath = inUnit(unit, '.env-example');
    const env = await ctx.workspace.read(envPath);
    if (env !== null) {
      const missing = tools.filter((tool) => !env.includes(`${buildEnvKey(tool)}=`));
      if (missing.length > 0) {
        await ctx.workspace.write(
          envPath,
          `${env.endsWith('\n') ? env : `${env}\n`}${missing.map((tool) => `${buildEnvKey(tool)}=${buildDefaultUrl(tool)}\n${buildPasswordKey(tool)}=\n`).join('')}`,
        );
      }
    }
  }
}
