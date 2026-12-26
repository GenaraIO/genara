import { applyBootstrap, type AppUnit, buildAppUnits, definePlugin, HELPERS, inScope, inUnit, optionsFor, type PluginContext, referenceOf } from '@genara-io/plugin-sdk';
import { addImport } from './add-import.js';
import { decorateControllers } from './decorate.js';

/**
 * Tier 4: this plugin writes one file of its own and CHANGES a shared one (`src/main.ts`, owned
 * by genara/nestjs-service, and edited by the user as well). Two things make that safe, and
 * neither is a comment marker — a marker is something a user can delete by accident:
 *
 *  1. `applyBootstrap` anchors on the `app.listen(...)` CALL and is idempotent: if the call is
 *     already there, nothing happens. Re-running the generator never stacks it twice.
 *  2. The kernel's three-way sync (generateStack) merges per element/member, so a hand-written
 *     line in main.ts survives regeneration and a real collision is reported as a conflict
 *     instead of being overwritten.
 */

const SWAGGER_VERSION = '^12.1.1';

/** Tag per top-level route group, so the document is navigable without hand-written tags; in a workload one per service. */
const tagsOf = (ctx: PluginContext, unit: AppUnit): string[] => {
  if (unit.grouped) return unit.serviceIds.flatMap((id) => ctx.specData.services[id]?.name ?? []).map(HELPERS.kebab).sort();
  const endpoints = Object.values(ctx.specData.endpoints ?? {}).filter((endpoint) => unit.serviceIds.includes(endpoint.serviceId));
  const tags = endpoints.map((endpoint) => endpoint.path.split('/').filter(Boolean)[0]).filter(
    (segment): segment is string => Boolean(segment) && !segment!.startsWith(':'),
  );
  return [...new Set(tags)].sort();
};

const quote = (value: string): string => JSON.stringify(value);

function renderSetup(ctx: PluginContext, unit: AppUnit, name: string, description: string, exposeUi: unknown): string {
  const ui = exposeUi !== false;
  const tags = tagsOf(ctx, unit);

  return `import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

// Where the document is mounted. The machine-readable form is always served at
// \`\${SWAGGER_PATH}-json\`; \`ui\` only decides whether the browser page exists too — a UI on an
// internal service is an extra surface, so it is a declared option, not a given.
export const SWAGGER_PATH = 'docs';

export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle(${quote(name)})
    .setDescription(${quote(description)})
    .setVersion('1.0')
${tags.map((tag) => `    .addTag(${quote(tag)})\n`).join('')}    .build();

  // A factory, not a document: Nest builds the spec lazily on first request, so startup does not
  // pay for it (docs.nestjs.com/openapi/introduction).
  SwaggerModule.setup(SWAGGER_PATH, app, () => SwaggerModule.createDocument(app, config), {
    // \`ui\`, not the deprecated \`swaggerUiEnabled\` — checked against the current NestJS OpenAPI
    // docs, not from memory. Disabling the UI leaves the JSON/YAML definitions reachable.
    ui: ${ui},
  });
}
`;
}

export default definePlugin({
  async apply(ctx) {
    const own = referenceOf(ctx, 'genara/swagger');
    // Without a scope of its own it follows genara/nestjs: a service of another framework has no app to join.
    const scope = own?.serviceIds?.length ? own.serviceIds : referenceOf(ctx, 'genara/nestjs')?.serviceIds;
    for (const unit of buildAppUnits(ctx)) {
      if (!inScope(unit, scope)) continue;
      // One document per app: a service on its own keeps its description, a group is named after itself.
      const service = ctx.specData.services?.[unit.serviceIds[0]!];
      const name = unit.name;
      const description = unit.grouped ? `OpenAPI document for ${name}.` : (service?.description ?? `OpenAPI document for ${name}.`);

      const mainPath = inUnit(unit, 'src/main.ts');
      const main = await ctx.workspace.read(mainPath);
      if (main === null) {
        throw new Error(`genara/nestjs left no ${mainPath} to weave into`);
      }

      await ctx.workspace.write(inUnit(unit, 'src/swagger.ts'), renderSetup(ctx, unit, name, description, optionsFor(ctx, own, unit).exposeUi));

      // Not gated: genara/nestjs rewrites package.json fresh every render (unconditional),
      // so re-merging the dependency has to happen every time too.
      await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), {
        dependencies: { '@nestjs/swagger': SWAGGER_VERSION },
      });

      // Not gated: main.ts is rewritten fresh (undecorated) by genara/nestjs every render, so the
      // weave below must run every time -- it is already self-gating (`woven !== main`).
      //
      // No `imports` on the contribution: applyBootstrap would route them through mergeImports,
      // which re-sorts every import in a file this plugin does not own. See src/add-import.ts.
      const result = applyBootstrap({ path: mainPath, source: main }, [
        { hook: 'beforeListen', call: 'setupSwagger(app)' },
      ]);

      for (const skipped of result.skipped) ctx.log('info', `${mainPath}: ${skipped}`);

      const woven =
        result.applied.length > 0
          ? addImport(result.source, "import { setupSwagger } from './swagger';")
          : result.source;

      if (woven !== main) await ctx.workspace.write(mainPath, woven);

      await decorateControllers(ctx, unit);
    }
  },
});
