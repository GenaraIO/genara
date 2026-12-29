import { applyBootstrap, type AppUnit, HELPERS, inUnit, type PluginContext, readElements, resolveDataType, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { kebabCase } from '@genara-io/genarajs';
import { addImport } from './add-import.js';
import { decorateControllers } from './decorate.js';
import type { App } from './edit.js';

// Kept like genara/swagger writes them, so a project that changes over sees no difference: src/swagger.ts, the package and the decorators.
const SWAGGER_VERSION = '^12.1.1';

export const isNestjsApp = async (ctx: PluginContext, { unit }: App): Promise<boolean> =>
  (await ctx.workspace.exists(inUnit(unit, 'nest-cli.json'))) && (await ctx.workspace.exists(inUnit(unit, 'src/main.ts')));

/** Tag per top-level route group, so the document is navigable without hand-written tags; in a workload one per service. */
function listTags(ctx: PluginContext, unit: AppUnit): string[] {
  if (unit.grouped) return unit.serviceIds.flatMap((id) => ctx.specData.services[id]?.name ?? []).map(HELPERS.kebab).sort();
  const endpoints = Object.values(ctx.specData.endpoints ?? {}).filter((endpoint) => unit.serviceIds.includes(endpoint.serviceId));
  const tags = endpoints.flatMap((endpoint) => endpoint.path.split('/').filter(Boolean)[0] ?? []).filter((segment) => !segment.startsWith(':'));
  return [...new Set(tags)].sort();
}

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

const CHECKED_OPTIONS = `, {
    // Runs wherever the document leaves the app: JSON, YAML and the script of the page, which holds all of it.
    patchDocumentOnRequest: async (request, _response, document) => {
      await checkReader(app, request);
      return document;
    },
  }`;

function renderSetup(tags: string[], { title, description }: App, isChecked: boolean): string {
  return `${isChecked ? CHECK_IMPORTS : "import type { INestApplication } from '@nestjs/common';\n"}import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
${isChecked ? "import { TokenProvider } from './access-control/token.provider';\n" : ''}
// The page is at this path, the document at \`\${SWAGGER_PATH}-json\` and \`\${SWAGGER_PATH}-yaml\`.
export const SWAGGER_PATH = 'docs';

${isChecked ? CHECK_READER : ''}export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle(${JSON.stringify(title)})
    .setDescription(${JSON.stringify(description)})
    .setVersion('1.0')
${tags.map((tag) => `    .addTag(${JSON.stringify(tag)})\n`).join('')}${isChecked ? '    .addBearerAuth()\n' : ''}    .build();

  // A factory, not a document: Nest builds the spec lazily on first request, so startup does not
  // pay for it (docs.nestjs.com/openapi/introduction).
  SwaggerModule.setup(SWAGGER_PATH, app, () => SwaggerModule.createDocument(app, config)${isChecked ? CHECKED_OPTIONS : ''});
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

/** The files of the types in the document: those of the routes and all types inside them. */
function listDocumentedFiles(ctx: PluginContext, unit: AppUnit): Set<string> {
  const found = new Set<string>();
  const files = new Set<string>();
  const open = unit.serviceIds.flatMap((id) => resolveServiceEndpoints(ctx.specData, id)).flatMap(({ inputs, success, others }) => [...Object.values(inputs), success?.dataType, ...others.map(({ dataType }) => dataType)]);
  while (open.length > 0) {
    const type = open.pop();
    if (type === undefined || type.isPredefined || found.has(type.id)) continue;
    found.add(type.id);
    files.add(inUnit(unit, `src/dto/${kebabCase(type.name)().toString()}.dto.ts`));
    open.push(...type.fields.map(({ dataTypeId }) => resolveDataType(ctx.specData, dataTypeId)));
  }
  return files;
}

/** The types of the document that are no class: at runtime nothing is left of them, so it cannot show their fields. */
async function listTypesWithoutClass(ctx: PluginContext, unit: AppUnit): Promise<string[]> {
  const documented = listDocumentedFiles(ctx, unit);
  const paths = (await ctx.workspace.list(inUnit(unit, 'src/dto'))).filter((path) => documented.has(path)).sort();
  const names = await Promise.all(
    paths.map(async (path) => {
      const elements = readElements((await ctx.workspace.read(path)) ?? '');
      return elements.length > 0 && !elements.some(({ kind }) => kind === 'class') ? [path.slice(path.lastIndexOf('/') + 1, -'.dto.ts'.length)] : [];
    }),
  );
  return names.flat();
}

export async function writeNestjs(ctx: PluginContext, app: App): Promise<void> {
  const { unit } = app;
  const mainPath = inUnit(unit, 'src/main.ts');
  const main = (await ctx.workspace.read(mainPath))!;
  // genara/nestjs writes this file into an app that asks its callers for a token.
  const isChecked = await ctx.workspace.exists(inUnit(unit, 'src/access-control/token.provider.ts'));

  await ctx.workspace.write(inUnit(unit, 'src/swagger.ts'), await useModelNames(ctx, unit, renderSetup(listTags(ctx, unit), app, isChecked)));
  await ctx.workspace.mergeJson(inUnit(unit, 'package.json'), { dependencies: { '@nestjs/swagger': SWAGGER_VERSION } });
  // Reads types, enums and the rules of class-validator off the DTO classes while `nest build` runs (docs.nestjs.com/openapi/cli-plugin).
  await ctx.workspace.mergeJson(inUnit(unit, 'nest-cli.json'), { compilerOptions: { plugins: ['@nestjs/swagger'] } });

  // No `imports` on the contribution: applyBootstrap would re-sort every import of a file genara/nestjs owns.
  const woven = applyBootstrap({ path: mainPath, source: main }, [{ hook: 'beforeListen', call: 'setupSwagger(app)' }]);
  if (woven.applied.length === 0) throw new Error(`${mainPath}: found no app.listen() to set the document up before: ${woven.skipped.join('; ')}`);
  await ctx.workspace.write(mainPath, addImport(woven.source, "import { setupSwagger } from './swagger';"));
  await decorateControllers(ctx, unit, isChecked);

  const missing = await listTypesWithoutClass(ctx, unit);
  if (missing.length > 0) ctx.log('warn', `${unit.name}: the API document lacks the fields of ${missing.join(', ')}, since NestJS reads them off classes only; the style of genara/class-validator writes classes`);
}
