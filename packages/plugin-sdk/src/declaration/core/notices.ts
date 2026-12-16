import type { LanguageProfile } from './profile.js';
import { resolveFieldNaming, type DeclarationField, type ModelDeclarationSpec } from './render.js';

/**
 * What a style renders differently from the spec without failing: the export still writes the code,
 * the editor and the export check show it. Each kind is a fact; the wording lives with the caller.
 */
export type DeclarationNotice =
  /** Two or more fields end up under one name in this language. */
  | { kind: 'name-collision'; name: string; fields: string[] }
  /** The language renamed the field and the style has no alias: the wire name changes. */
  | { kind: 'renamed'; field: string; name: string }
  /** The field may be null, and the style has no way to say so. */
  | { kind: 'nullable-unsupported'; field: string }
  /** A plugin type has no mapping for this target and renders as its base type. */
  | { kind: 'type-fallback'; field: string; type: string; base: string };

/** Groups of fields that render under the same name, in field order; a name used once is left out. */
export function findFieldNameCollisions(
  spec: ModelDeclarationSpec,
  fields: readonly Pick<DeclarationField, 'name'>[],
  profile: LanguageProfile,
): { name: string; fields: string[] }[] {
  const byName = new Map<string, string[]>();
  for (const field of fields) {
    const { attribute } = resolveFieldNaming(spec, field.name, profile);
    byName.set(attribute, [...(byName.get(attribute) ?? []), field.name]);
  }
  return [...byName].filter(([, names]) => names.length > 1).map(([name, names]) => ({ name, fields: names }));
}

/**
 * Groups of type names that collide once the language writes them, by `keyFor` (the profile's
 * `buildTypeKey` unless the caller names how its generator writes a type).
 */
export function findTypeNameCollisions(
  names: readonly string[],
  keyFor: (name: string) => string,
): { name: string; types: string[] }[] {
  const byKey = new Map<string, string[]>();
  for (const name of names) {
    const key = keyFor(name);
    byKey.set(key, [...(byKey.get(key) ?? []), name]);
  }
  return [...byKey].filter(([, types]) => types.length > 1).map(([name, types]) => ({ name, types }));
}

const supportsNullable = (spec: ModelDeclarationSpec, field: DeclarationField): boolean =>
  spec.nullableTemplate !== undefined ||
  spec.nullableAnnotation !== undefined ||
  (!field.isRequired && spec.nullishTemplate !== undefined);

/** Everything about these fields the style renders other than the spec says, in field order. */
export function collectDeclarationNotices(
  spec: ModelDeclarationSpec,
  fields: readonly DeclarationField[],
  profile: LanguageProfile,
): DeclarationNotice[] {
  const notices: DeclarationNotice[] = findFieldNameCollisions(spec, fields, profile).map((collision) => ({
    kind: 'name-collision',
    ...collision,
  }));
  for (const field of fields) {
    const naming = resolveFieldNaming(spec, field.name, profile);
    if (naming.renamed) notices.push({ kind: 'renamed', field: field.name, name: naming.attribute });
    if (field.isNullable === true && spec.kind !== 'enum' && !supportsNullable(spec, field)) {
      notices.push({ kind: 'nullable-unsupported', field: field.name });
    }
    const fallback = field.resolved.fallback;
    if (fallback !== undefined) notices.push({ kind: 'type-fallback', field: field.name, ...fallback });
  }
  return notices;
}
