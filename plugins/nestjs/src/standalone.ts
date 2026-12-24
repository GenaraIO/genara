import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';

import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NEST_CLI_JSON } from './nest-cli.js';
import { guardTs } from './guard-ts.js';
import { readmeMd } from './readme.js';
import { envExample, type EnvVariable } from './env-example.js';
import { SCHEMA_VALIDATION_PIPE } from './schema-validation-pipe.js';
import { appModuleTs } from './app-module.js';
import { serviceTs } from './service-ts.js';
import { packageJson } from './package-json.js';
import { MAIN_TS } from './main-ts.js';
import { COOKIES_DTO_DECORATOR } from './cookies-dto-decorator.js';
import { GITIGNORE } from './gitignore.js';
import { CLAUDE_MD, RESOURCES_CLAUDE_MD } from './claude-md.js';
import { TSCONFIG_JSON } from './tsconfig.js';
import { TSCONFIG_BUILD_JSON } from './tsconfig-build.js';
import { DeclarationStyleError, declarationStyleRef, HELPERS, resolveDeclarationStyle, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { builtinModelStyleIds } from '@genara-io/plugin-sdk/declaration';
import { renderService } from './template/render';
import { templateDeclarations } from './template/declaration';
import { appModuleTs as resourceModuleTs, controllerTs, serviceTs as resourceServiceTs } from './resources/render.js';
import { listResources } from './resources/resources.js';
import type { PluginInput } from './template/plugin-input';

// Owned by genara/prisma / prettier / eslint — not taken over here.
const FOREIGN_PATHS = new Set([
  'prisma/schema.prisma',
  'prisma.config.ts',
  'src/prisma.service.ts',
  '.prettierrc',
  'eslint.config.mjs',
]);

// Written from own content, skipped when harvesting the template. `src/main.ts` belongs under
// MAIN_TS_PATH instead: genara/swagger reads it back every run and aborts if it is missing.
const OWNED_PATHS = new Map<string, string>([['nest-cli.json', NEST_CLI_JSON], ['src/decorators/cookies-dto.decorator.ts', COOKIES_DTO_DECORATOR], ['.gitignore', GITIGNORE], ['CLAUDE.md', CLAUDE_MD], ['tsconfig.json', TSCONFIG_JSON], ['tsconfig.build.json', TSCONFIG_BUILD_JSON]]);

// Nothing uses it, so the layout with a folder per resource leaves it out, like the guard.
const COOKIES_PATH = 'src/decorators/cookies-dto.decorator.ts';

const MAIN_TS_PATH = 'src/main.ts';

// Conditional, so not in OWNED_PATHS: the template renders it only for a declaration with
// `validation: "schema"`, and the write below repeats that condition.
const PIPE_PATH = 'src/pipes/schema-validation.pipe.ts';

// The three files other plugins merge into; written here already trimmed, never harvested.
const mergePathsOf = (serviceDir: string): Set<string> =>
  new Set(['src/app.module.ts', `src/${serviceDir}.service.ts`, 'package.json']);

// A data type's own style wins, resolved through the plugin it names; without one the template
// default applies. Contributed vocabulary is static manifest data from ALL installed plugins.
function pluginInputOf(ctx: PluginContext): PluginInput {
  const manifests = ctx.plugins.all().map((info) => info.manifest);

  // The renderer requires `source`, the manifest schema has no field for it, and the answer is
  // never in doubt: a contributed type comes from the plugin contributing it. "core" stays
  // reserved for the built-in vocabulary, which reaches the renderer another way.
  const dataTypes = manifests.flatMap((manifest) =>
    (manifest.contributes.dataTypes ?? []).map((dataType) => ({
      ...dataType,
      source: manifest.id,
    })),
  );

  const typeMappings: NonNullable<PluginInput['typeMappings']> = {};
  for (const manifest of manifests) {
    for (const [typeId, mappings] of Object.entries(manifest.contributes.typeMappings ?? {})) {
      typeMappings[typeId] = { ...typeMappings[typeId], ...mappings };
    }
  }

  const constraintMappings: NonNullable<PluginInput['constraintMappings']> = {};
  for (const manifest of manifests) {
    for (const [key, mappings] of Object.entries(manifest.contributes.constraintMappings ?? {})) {
      constraintMappings[key] = { ...constraintMappings[key], ...mappings };
    }
  }

  const declarationByDataType: NonNullable<PluginInput['declarationByDataType']> = {};
  // Per reason the data types it hits, so one render names every type to fix instead of the first.
  const unresolved = new Map<string, string[]>();
  for (const [id, dataType] of Object.entries(ctx.specData.dataTypes ?? {})) {
    const ref = declarationStyleRef(dataType.declarationStyle, dataType.declarationStylePlugin);
    if (!ref) continue;

    // The style this plugin renders by default: it needs no plugin to provide it, unless the data type names one.
    if (ref.kind !== 'plugin' && ref.style === templateDeclarations().defaultId && !manifests.some((manifest) => (manifest.contributes.declarationStyles ?? []).some((entry) => entry.id === ref.style))) continue;

    let owner: ReturnType<typeof resolveDeclarationStyle>;
    try {
      owner = resolveDeclarationStyle(ref, manifests);
    } catch (error) {
      if (!(error instanceof DeclarationStyleError)) throw error;
      unresolved.set(error.message, [...(unresolved.get(error.message) ?? []), dataType.name]);
      continue;
    }
    // Another language's built-in, such as Go's `struct`: this TypeScript service renders its default.
    if (owner.language !== undefined) continue;

    // From the template's own table; passing it through would become `defaultDeclaration`.
    if (!owner.manifest) {
      const builtin = templateDeclarations().declarations.find(
        (entry) => entry.id === owner.style,
      );
      if (!builtin) {
        throw new Error(`the template renders no built-in declaration style "${owner.style}"`);
      }
      declarationByDataType[id] = builtin;
      continue;
    }

    if (!owner.manifest.contributes.modelDeclaration) {
      throw new Error(
        `plugin "${owner.manifest.id}" contributes declaration style "${owner.style}" but no modelDeclaration to render it with`,
      );
    }
    declarationByDataType[id] = owner.manifest.contributes.modelDeclaration;
  }
  if (unresolved.size > 0) throw new Error(formatStyleErrors(unresolved, manifests));

  return {
    inputVersion: 1,
    ...(dataTypes.length > 0 ? { dataTypes } : {}),
    ...(Object.keys(typeMappings).length > 0 ? { typeMappings } : {}),
    ...(Object.keys(constraintMappings).length > 0 ? { constraintMappings } : {}),
    ...(Object.keys(declarationByDataType).length > 0 ? { declarationByDataType } : {}),
  };
}

/** The styles a data type of this TypeScript service can take: the built-in shapes and those an installed plugin renders. */
function listDeclarationStyles(manifests: PluginManifestV2[]): string[] {
  const contributed = manifests.flatMap((manifest) =>
    manifest.contributes.modelDeclaration ? (manifest.contributes.declarationStyles ?? []).map((entry) => `${entry.id} (${manifest.id})`) : [],
  );
  return [...builtinModelStyleIds('typescript'), ...contributed];
}

// One line for every data type whose style did not resolve, then what would.
function formatStyleErrors(unresolved: Map<string, string[]>, manifests: PluginManifestV2[]): string {
  const reasons = [...unresolved].map(([reason, names]) => `${names.length === 1 ? 'data type' : 'data types'} ${names.join(', ')}: ${reason}`);
  return `${reasons.join('; ')}; available declaration styles: ${listDeclarationStyles(manifests).join(', ')}`;
}

// Paired from ctx.specData, not ctx.spec.variableProvider: the SDK harness hands plugin tests
// `stubSpec()`, an empty object, so every provider is undefined there.
function variablesOf(ctx: PluginContext, serviceId: string): EnvVariable[] {
  const variables = ctx.specData.variables ?? {};
  const byName = new Map<string, EnvVariable>();

  for (const association of Object.values(ctx.specData.variableServiceAssociations ?? {})) {
    if (association.serviceId !== serviceId) continue;
    const variable = variables[association.variableId];
    if (!variable) continue;
    byName.set(variable.name, {
      name: variable.name,
      description: variable.description,
      kind: variable.kind,
      value: association.overrideValue ?? variable.value,
    });
  }

  return [...byName.values()];
}

function collectFiles(root: string, prefix = ''): { path: string; content: string }[] {
  const files: { path: string; content: string }[] = [];
  const pending: string[] = [prefix];
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const entry of readdirSync(join(root, current), { withFileTypes: true })) {
      const relative = current ? `${current}/${entry.name}` : entry.name;
      if (entry.isDirectory()) pending.push(relative);
      else files.push({ path: relative, content: readFileSync(join(root, relative), 'utf8') });
    }
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

/** A folder per resource with a controller and a service that has every method, and an app module that registers them all. */
async function writeResources(ctx: PluginContext, serviceId: string, dir: string, plugins: PluginInput): Promise<void> {
  const resources = listResources(ctx.specData, serviceId);
  for (const resource of resources) {
    const base = `${dir}/src/${resource.folder}/${resource.folder}`;
    if (resource.endpoints.length > 0) await ctx.workspace.write(`${base}.controller.ts`, controllerTs(ctx.specData, resource, plugins));
    await ctx.workspace.write(`${base}.service.ts`, resourceServiceTs(ctx.specData, resource, plugins));
  }
  await ctx.workspace.write(`${dir}/src/app.module.ts`, resourceModuleTs(resources));
}

/** One service as its own app in `dir` (services/<name>, as units.ts reads it); file names inside take the kebab-case name. With `byResource` each resource gets a folder. */
export async function applyStandalone(ctx: PluginContext, serviceId: string, dir: string, byResource: boolean): Promise<void> {
  {
    const service = ctx.specData.services[serviceId];
    if (!service) throw new Error(`unknown service id ${serviceId}`);

    const pluginInput = pluginInputOf(ctx);
    // The frozen template types its model against spec 13.x (kind masked); it reads no `kind` of ours.
    const model = ctx.specData as unknown as Parameters<typeof renderService>[0]['model'];
    const tree = renderService({ serviceId, model, plugins: pluginInput });

    const scratch = mkdtempSync(join(tmpdir(), 'nestjs-service-'));
    try {
      await tree.writeToDisk(scratch);
      const [serviceDir] = readdirSync(scratch);
      if (!serviceDir) throw new Error('template rendered nothing');

      const rendered = collectFiles(join(scratch, serviceDir));

      // Read off the render, so it is the template's own condition by construction. Recomputing it
      // needs ctx.spec.dataTypeProvider, which is dead ground in plugin tests (see variablesOf).
      const pipeRendered = rendered.some((file) => file.path === PIPE_PATH);
      const mergePaths = mergePathsOf(serviceDir);

      for (const file of rendered) {
        if (file.path.endsWith('.regex')) continue;
        if (FOREIGN_PATHS.has(file.path)) continue;
        if (OWNED_PATHS.has(file.path)) continue;
        if (file.path === MAIN_TS_PATH) continue;
        if (file.path === `src/${HELPERS.kebab(service.name)}.guard.ts`) continue;
        if (file.path === 'README.md') continue;
        if (file.path === '.env-example') continue;
        if (file.path === PIPE_PATH) continue;
        if (mergePaths.has(file.path)) continue;
        if (byResource && file.path === `src/${serviceDir}.controller.ts`) continue;

        await ctx.workspace.write(`${dir}/${file.path}`, file.content);
      }

      if (byResource) await writeResources(ctx, serviceId, dir, pluginInput);
      else {
        await ctx.workspace.write(`${dir}/src/${HELPERS.kebab(service.name)}.guard.ts`, guardTs(service.name));
        await ctx.workspace.write(`${dir}/src/app.module.ts`, appModuleTs(service.name));
        await ctx.workspace.write(`${dir}/src/${serviceDir}.service.ts`, serviceTs(service.name));
      }
      await ctx.workspace.write(`${dir}/README.md`, readmeMd(ctx, serviceId, dir, byResource));
      await ctx.workspace.write(`${dir}/.env-example`, envExample(variablesOf(ctx, serviceId)));
      await ctx.workspace.write(
        `${dir}/package.json`,
        packageJson(HELPERS.kebab(service.name), service.description),
      );
      await ctx.workspace.write(`${dir}/${MAIN_TS_PATH}`, MAIN_TS);
      if (pipeRendered) {
        await ctx.workspace.write(`${dir}/${PIPE_PATH}`, SCHEMA_VALIDATION_PIPE);
      }

      for (const [path, content] of OWNED_PATHS) {
        if (byResource && path === COOKIES_PATH) continue;
        await ctx.workspace.write(`${dir}/${path}`, byResource && path === 'CLAUDE.md' ? RESOURCES_CLAUDE_MD : content);
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}
