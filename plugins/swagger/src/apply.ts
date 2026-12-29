import { appliesToUnit, applyBootstrap, type AppUnit, buildAppUnits, definePlugin, HELPERS, inUnit, optionsFor, type PluginContext } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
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

const CHECK_IMPORTS = `import { type INestApplication, UnauthorizedException } from '@nestjs/common';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { AuthenticationError } from '@nestjs/authentication';
`;

const CHECK_READER = `/** Lets a caller with a valid token go on; the routes of the document are no controllers, so no guard asks for one. */
async function checkReader(app: INestApplication, request: unknown): Promise<void> {
  const result = await app
    .get(TokenProvider, { strict: false })
    .authenticate(new ExecutionContextHost([request]))
    .catch((error: unknown) => {
      // An issuer that does not answer stays an error of its own: no fault of the caller.
      throw error instanceof AuthenticationError ? new UnauthorizedException(error.message) : error;
    });
  if (!result) throw new UnauthorizedException('The document asks for a token');
}

`;

const CHECKED_DOCUMENT = `    // Runs wherever the document leaves the app: JSON, YAML and the script of the page, which holds all of it.
    patchDocumentOnRequest: async (request, _response, document) => {
      await checkReader(app, request);
      return document;
    },
`;

function renderSetup(ctx: PluginContext, unit: AppUnit, name: string, description: string, exposeUi: unknown, isChecked: boolean): string {
  const ui = exposeUi !== false;
  const tags = tagsOf(ctx, unit);

  return `${isChecked ? CHECK_IMPORTS : "import type { INestApplication } from '@nestjs/common';\n"}import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
${isChecked ? "import { TokenProvider } from './access-control/token.provider';\n" : ''}
// Where the document is mounted. The machine-readable form is always served at
// \`\${SWAGGER_PATH}-json\`; \`ui\` only decides whether the browser page exists too — a UI on an
// internal service is an extra surface, so it is a declared option, not a given.
export const SWAGGER_PATH = 'docs';

${isChecked ? CHECK_READER : ''}export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle(${quote(name)})
    .setDescription(${quote(description)})
    .setVersion('1.0')
${tags.map((tag) => `    .addTag(${quote(tag)})\n`).join('')}${isChecked ? '    .addBearerAuth()\n' : ''}    .build();

  // A factory, not a document: Nest builds the spec lazily on first request, so startup does not
  // pay for it (docs.nestjs.com/openapi/introduction).
  SwaggerModule.setup(SWAGGER_PATH, app, () => SwaggerModule.createDocument(app, config), {
    // \`ui\`, not the deprecated \`swaggerUiEnabled\` — checked against the current NestJS OpenAPI
    // docs, not from memory. Disabling the UI leaves the JSON/YAML definitions reachable.
    ui: ${ui},
${isChecked ? CHECKED_DOCUMENT : ''}  });
}
`;
}

/** Nest reads the names of the fields off the classes, which call a field like "constructor" differently than the model. */
async function useModelNames(ctx: PluginContext, unit: AppUnit, setup: string): Promise<string> {
  // genara/nestjs writes this file into an app with such a field.
  if (!(await ctx.workspace.exists(inUnit(unit, 'src/utils/field-names.ts')))) return setup;
  const names = [...new Set(Object.values(ctx.specData.fields).flatMap(({ name }) => (TYPESCRIPT.renameProperty?.(name) === undefined ? [] : [name])))].sort();
  const call = 'SwaggerModule.createDocument(app, config)';
  // In the code: any of the names in quotes with the underscore of the class behind it, which goes.
  const renamed = `JSON.parse(JSON.stringify(${call}).replace(/"(${names.join('|')})_"/g, '"$1"'))`;
  return setup
    .replace('  // A factory, not', '  // The classes add an underscore to a name every object has; the document shows the name of the model.\n  // A factory, not')
    .replace(call, () => renamed);
}

export default definePlugin({
  async apply(ctx) {
    for (const unit of buildAppUnits(ctx)) {
      if (!appliesToUnit(ctx, 'genara/swagger', unit)) continue;
      // One document per app: a service on its own keeps its description, a group is named after itself.
      const service = ctx.specData.services?.[unit.serviceIds[0]!];
      const name = unit.name;
      const description = unit.grouped ? `OpenAPI document for ${name}.` : (service?.description ?? `OpenAPI document for ${name}.`);

      const mainPath = inUnit(unit, 'src/main.ts');
      const main = await ctx.workspace.read(mainPath);
      if (main === null) {
        throw new Error(`genara/nestjs left no ${mainPath} to weave into`);
      }

      // genara/nestjs writes this file into an app that asks its callers for a token.
      const isChecked = (await ctx.workspace.read(inUnit(unit, 'src/access-control/token.provider.ts'))) !== null;
      await ctx.workspace.write(inUnit(unit, 'src/swagger.ts'), await useModelNames(ctx, unit, renderSetup(ctx, unit, name, description, optionsFor(ctx, unit).exposeUi, isChecked)));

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

      await decorateControllers(ctx, unit, isChecked);
    }
  },
});
