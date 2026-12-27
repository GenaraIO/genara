import { type AppUnit, buildAppUnits, buildPathSegments, definePlugin, HELPERS, inScope, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';
import { type App, DOCUMENT_PATH, PAGE_PATH } from './edit.js';
import { isFastapiApp, writeFastapi } from './fastapi.js';
import { isGinApp, writeGin } from './gin.js';
import { isNestjsApp, writeNestjs } from './nestjs.js';
import { isSpringBootApp, writeSpringBoot } from './spring-boot.js';

/** One document per app: a service on its own keeps its description, a group is named after itself. */
function describeApp(ctx: PluginContext, unit: AppUnit): App {
  const description = unit.grouped ? undefined : ctx.specData.services[unit.serviceIds[0]!]?.description;
  return { unit, title: unit.name, description: description ?? `OpenAPI document for ${unit.name}.` };
}

/** The routes of the model that sit where the document or its page would. */
function listTakenPaths(ctx: PluginContext, unit: AppUnit): string[] {
  return Object.values(ctx.specData.endpoints ?? {}).flatMap(({ serviceId, method, path }) => {
    if (method !== 'GET' || !unit.serviceIds.includes(serviceId)) return [];
    const prefix = unit.grouped ? [HELPERS.kebab(ctx.specData.services[serviceId]!.name)] : [];
    const full = `/${[...prefix, ...buildPathSegments(path).map((segment) => ('text' in segment ? segment.text : `:${segment.param}`))].join('/')}`;
    return full === PAGE_PATH || full === DOCUMENT_PATH ? [full] : [];
  });
}

/** Writes the document of one app; false for a framework this plugin does not know. */
async function writeDocument(ctx: PluginContext, app: App): Promise<boolean> {
  if (await isNestjsApp(ctx, app)) await writeNestjs(ctx, app);
  else if (await isFastapiApp(ctx, app)) await writeFastapi(ctx, app);
  else if (await isSpringBootApp(ctx, app)) await writeSpringBoot(ctx, app);
  else if (await isGinApp(ctx, app)) await writeGin(ctx, app);
  else return false;
  return true;
}

export default definePlugin({
  async apply(ctx) {
    const scope = referenceOf(ctx, 'genara/openapi')?.serviceIds;
    const unknown: string[] = [];
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;
      const taken = listTakenPaths(ctx, unit);
      if (taken.length > 0) {
        ctx.log('warn', `${unit.name}: serves GET ${taken.join(' and ')} itself, so it gets no API document; move that route to another path`);
        continue;
      }
      if (!(await writeDocument(ctx, describeApp(ctx, unit)))) unknown.push(unit.name);
    }
    if (unknown.length > 0) ctx.log('warn', `${unknown.join(', ')}: not an app of genara/nestjs, genara/fastapi, genara/gin or genara/spring-boot, so it gets no API document`);
  },
});
