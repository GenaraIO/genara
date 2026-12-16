import type { Target } from '../../spec.js';
import {
  buildConstraintMappings,
  resolveConstraints,
  resolveConstraintTarget,
  resolveRenderedTypeId,
  type ConstraintMappings,
  type FieldConstraints,
  type SkippedConstraint,
} from './constraints.js';
import { collectDeclarationNotices, type DeclarationNotice } from './notices.js';
import type { LanguageProfile } from './profile.js';
import { renderDeclaration, type DeclarationField, type ModelDeclarationSpec } from './render.js';
import {
  buildVocabulary,
  resolveType,
  type DataTypeDefinition,
  type ResolvedType,
  type TypeMapping,
  type TypeMappings,
} from './vocabulary.js';

/** Structural on purpose: both `PluginManifestV2` and the frontend's manifest type satisfy it. */
export type DeclarationContributor = {
  id: string;
  contributes?: {
    // `semantics` stays a plain string here: the wire format and the frontend carry it that way,
    // and no part of rendering reads it.
    dataTypes?: readonly {
      id: string;
      label: string;
      semantics: string;
      base?: string;
      source?: string;
      mappings: Record<string, TypeMapping>;
    }[];
    typeMappings?: TypeMappings;
    constraintMappings?: ConstraintMappings;
    modelDeclaration?: ModelDeclarationSpec;
    declarationStyles?: readonly { id: string }[];
  };
};

export type PreviewField = {
  name: string;
  type: string;
  isRequired: boolean;
  /** The value may be null; absent means it may not. */
  isNullable?: boolean;
  isArray: boolean;
  constraints?: FieldConstraints;
};

/** A style names its plugin: two plugins may contribute the same id. */
export type PreviewStyleRef =
  | { kind: 'builtin'; style: string }
  | { kind: 'plugin'; pluginId: string; style: string };

/** The language's own types plus what the plugins add; a type without `source` belongs to its plugin. */
export function declarationVocabulary(
  base: readonly DataTypeDefinition[],
  contributors: readonly DeclarationContributor[],
): Map<string, DataTypeDefinition> {
  const dataTypes: DataTypeDefinition[] = [];
  const mappings: TypeMappings = {};

  for (const contributor of contributors) {
    for (const dataType of contributor.contributes?.dataTypes ?? []) {
      dataTypes.push({
        ...dataType,
        semantics: dataType.semantics as DataTypeDefinition['semantics'],
        source: dataType.source ?? contributor.id,
      });
    }

    for (const [typeId, bySelector] of Object.entries(contributor.contributes?.typeMappings ?? {})) {
      mappings[typeId] = { ...(mappings[typeId] ?? {}), ...bySelector };
    }
  }

  return buildVocabulary(base, dataTypes, mappings);
}

/** The language's own constraint mappings plus what the plugins add. */
export const collectConstraintMappings = (
  base: ConstraintMappings,
  contributors: readonly DeclarationContributor[],
): ConstraintMappings =>
  buildConstraintMappings(
    base,
    contributors.map((contributor) => contributor.contributes?.constraintMappings ?? {}),
  );

/** The declaration behind a chosen style — one of the given built-ins, or the owning plugin's. */
export function modelDeclarationFor(
  ref: PreviewStyleRef,
  contributors: readonly DeclarationContributor[],
  builtins: Readonly<Record<string, ModelDeclarationSpec>>,
): ModelDeclarationSpec | undefined {
  if (ref.kind === 'builtin') return builtins[ref.style];

  const owner = contributors.find((contributor) => contributor.id === ref.pluginId);
  const contributesStyle = (owner?.contributes?.declarationStyles ?? []).some(
    (style) => style.id === ref.style,
  );

  return contributesStyle ? owner?.contributes?.modelDeclaration : undefined;
}

// Callers carry field types in the spec's spelling ("STRING") or the frontend's ("string"); a
// name in neither is a project-defined type, which renders as its own expression.
function resolveFieldType(
  vocabulary: Map<string, DataTypeDefinition>,
  fieldType: string,
  target: Target,
): ResolvedType {
  const id = vocabulary.has(fieldType) ? fieldType : fieldType.toUpperCase();
  if (!vocabulary.has(id)) return { type: fieldType, imports: [], annotations: [] };

  return resolveType(vocabulary, id, target);
}

export type FieldConstraintIssues = { field: string; skipped: SkippedConstraint[] };

/** The fields as the renderer takes them: types resolved, constraints mapped for this style, the stored ones kept. */
export function buildDeclarationFields(
  spec: ModelDeclarationSpec,
  fields: readonly PreviewField[],
  vocabulary: Map<string, DataTypeDefinition>,
  profile: LanguageProfile,
  constraintMappings: ConstraintMappings,
): DeclarationField[] {
  const target = spec.strategy ? profile.target(spec.strategy) : profile.target();

  return fields
    .filter((field) => field.name.trim())
    .map((field) => {
      const type = resolveRenderedTypeId(vocabulary, field.type, field.constraints);
      const constraints = resolveConstraints({
        constraints: field.constraints,
        mappings: constraintMappings,
        target,
        valueTarget: resolveConstraintTarget(vocabulary, type),
        isArray: field.isArray,
        literals: profile,
        acceptsChecks: spec.constraintTemplate !== undefined,
      });
      return {
        name: field.name.trim(),
        isArray: field.isArray,
        isRequired: field.isRequired,
        ...(field.isNullable === true ? { isNullable: true } : {}),
        resolved: resolveFieldType(vocabulary, type, target),
        ...(constraints ? { constraints, stored: field.constraints } : {}),
      };
    });
}

/**
 * The finished declaration, placeholders resolved — same spec, vocabulary and renderer the
 * generator uses. Throws where the generator would: a field type with no mapping for the target.
 */
export function renderModelDeclaration(
  spec: ModelDeclarationSpec,
  name: string,
  fields: readonly PreviewField[],
  vocabulary: Map<string, DataTypeDefinition>,
  profile: LanguageProfile,
  constraintMappings: ConstraintMappings = profile.constraintMappings,
): string {
  const typeName = profile.typeName(name.trim() || 'TypeName');
  const camelName = profile.typeName(
    typeName.charAt(0).toLowerCase() + typeName.slice(1),
  );
  const declared = buildDeclarationFields(spec, fields, vocabulary, profile, constraintMappings);

  return renderDeclaration(spec, declared, profile)
    .replaceAll('{TypeName}', typeName)
    .replaceAll('{typeName}', camelName);
}

/** Per field, the stored constraints this style leaves out, and why. Fields without any are omitted. */
export function collectConstraintIssues(
  spec: ModelDeclarationSpec,
  fields: readonly PreviewField[],
  vocabulary: Map<string, DataTypeDefinition>,
  profile: LanguageProfile,
  constraintMappings: ConstraintMappings = profile.constraintMappings,
): FieldConstraintIssues[] {
  return buildDeclarationFields(spec, fields, vocabulary, profile, constraintMappings).flatMap((field) =>
    field.constraints?.skipped.length ? [{ field: field.name, skipped: field.constraints.skipped }] : [],
  );
}

/** What this style renders other than the spec says: name collisions, renames, nullability, type fallbacks. */
export function collectFieldNotices(
  spec: ModelDeclarationSpec,
  fields: readonly PreviewField[],
  vocabulary: Map<string, DataTypeDefinition>,
  profile: LanguageProfile,
  constraintMappings: ConstraintMappings = profile.constraintMappings,
): DeclarationNotice[] {
  return collectDeclarationNotices(spec, buildDeclarationFields(spec, fields, vocabulary, profile, constraintMappings), profile);
}
