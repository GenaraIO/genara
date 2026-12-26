import { applyModuleRegistration, buildAppUnits, buildGraph, HELPERS, inScope, inUnit, type PluginContext, referenceOf, selectTools } from '@genara-io/plugin-sdk';
import { PG_VERSION, PGVECTOR, clientService, envBlock, envPrefix, readVectorSettings } from './client-files.js';

/** For every NestJS app whose services draw an arrow into a pgvector tool: a typed client per tool, registered in the app module. */
export async function writeClients(ctx: PluginContext): Promise<void> {
  const own = referenceOf(ctx, PGVECTOR);
  // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
  const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
  const tools = new Set(selectTools(ctx.specData, PGVECTOR).map((tool) => tool.name));
  const edges = buildGraph(ctx).toolEdges;
  const names = new Map(Object.values(ctx.specData.services ?? {}).map((service) => [service.id!, service.name]));
  const settings = readVectorSettings(ctx.config.options);
  for (const unit of buildAppUnits(ctx)) {
    if (!inScope(unit, scope)) continue;
    const members = new Set(unit.serviceIds.map((id) => names.get(id)));
    const reached = [...new Set(edges.filter((edge) => edge.fromKind === 'service' && members.has(edge.from) && tools.has(edge.to)).map((edge) => edge.to))].sort();
    if (reached.length === 0) continue;

    const modulePath = inUnit(unit, 'src/app.module.ts');
    const moduleSource = await ctx.workspace.read(modulePath);
    if (moduleSource === null) throw new Error(`genara/nestjs left no ${modulePath} to register into`);

    const registrations = reached.map((tool) => ({ symbol: `${HELPERS.pascal(tool)}VectorService`, from: `./${tool}.pgvector.service` }));
    for (const [index, tool] of reached.entries()) {
      await ctx.workspace.write(inUnit(unit, `src/${tool}.pgvector.service.ts`), clientService(registrations[index]!.symbol, tool, settings));
    }
    const result = applyModuleRegistration({ path: modulePath, source: moduleSource }, 'providers', registrations);
    for (const skipped of result.skipped) ctx.log('info', `${modulePath}: ${skipped}`);
    if (result.source !== moduleSource) await ctx.workspace.write(modulePath, result.source);

    // genara/nestjs rewrites package.json every run; the merge has to follow every run.
    await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { pg: PG_VERSION }, devDependencies: { '@types/pg': PG_VERSION } });

    const envPath = inUnit(unit, '.env-example');
    const env = await ctx.workspace.read(envPath);
    if (env !== null) {
      const missing = reached.filter((tool) => !env.includes(`${envPrefix(tool)}_URL=`));
      if (missing.length > 0) await ctx.workspace.write(envPath, `${env.endsWith('\n') ? env : `${env}\n`}${missing.map(envBlock).join('')}`);
    }
  }
}
