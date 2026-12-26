import { DeclarationStyleError, declarationStyleRef, resolveDeclarationStyle, type PluginContext, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { builtinModelStyleIds } from '@genara-io/plugin-sdk/declaration';
import { templateDeclarations } from './template/declaration.js';
import type { PluginInput } from './template/plugin-input.js';

// A data type's own style wins, resolved through the plugin it names; without one the template
// default applies. Contributed vocabulary is static manifest data from ALL installed plugins.
export function buildPluginInput(ctx: PluginContext): PluginInput {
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
