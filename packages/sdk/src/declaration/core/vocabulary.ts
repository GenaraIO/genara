import { selectorChain, type Target } from '../../spec.js';

export type TypeSemantics =
  | 'text'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'temporal'
  | 'binary'
  | 'structured'
  | 'opaque';

export type TypeMapping = {
  /** Type expression in the target language. Absent = this selector only adds annotations. */
  type?: string;
  /** Full import statements the generated file needs. */
  imports?: string[];
  /** Role-specific additions, e.g. validator decorators without the leading marker. */
  annotations?: string[];
  /** Annotations with an argument from another package than the style's own; their import goes in `imports`. */
  externalAnnotations?: ExternalAnnotation[];
  arrayTemplate?: string;
  optionalTemplate?: string;
};

export type ExternalAnnotation = { name: string; argument: string };

export type DataTypeDefinition = {
  /** Referenced by the spec: `Field.dataTypeId` of a predefined type is this id. */
  id: string;
  label: string;
  semantics: TypeSemantics;
  /** Id of the core type this one is a refinement of; used where the plugin has no mapping. */
  base?: string;
  source: 'core' | string;
  mappings: Record<string, TypeMapping>;
};

export type ResolvedType = {
  type: string;
  /** The type is a project enum; a style with `enumAnnotation` validates it by that annotation. */
  isEnum?: boolean;
  imports: string[];
  annotations: string[];
  externalAnnotations?: ExternalAnnotation[];
  arrayTemplate?: string;
  optionalTemplate?: string;
  /** Set when the type has no mapping for the target and renders as its base type instead. */
  fallback?: { type: string; base: string };
};

/** Extra mappings for types that already exist, keyed by type id and then by selector. */
export type TypeMappings = Record<string, Record<string, TypeMapping>>;

/**
 * `base` is the language's own table — the types a project has before any plugin. Nothing here
 * knows which language that is; the selectors in the mappings decide.
 */
export function buildVocabulary(
  base: readonly DataTypeDefinition[],
  contributed: readonly DataTypeDefinition[] = [],
  mappings: TypeMappings = {},
): Map<string, DataTypeDefinition> {
  const vocabulary = new Map<string, DataTypeDefinition>();

  for (const definition of [...base, ...contributed]) {
    const existing = vocabulary.get(definition.id);
    if (existing && existing.source !== definition.source) {
      throw new Error(
        `Data type "${definition.id}" is claimed by both ${existing.source} and ${definition.source}`,
      );
    }
    vocabulary.set(definition.id, { ...definition, mappings: { ...definition.mappings } });
  }

  for (const [typeId, bySelector] of Object.entries(mappings)) {
    const definition = vocabulary.get(typeId);
    if (!definition) {
      throw new Error(`Mapping for unknown data type "${typeId}"`);
    }

    for (const [selector, mapping] of Object.entries(bySelector)) {
      // A base type may be refined for a selector it does not have yet, never overwritten.
      if (definition.mappings[selector]) {
        throw new Error(`Data type "${typeId}" already has a mapping for "${selector}"`);
      }
      definition.mappings[selector] = mapping;
    }
  }

  return vocabulary;
}

/**
 * `type` comes from the first selector that has one; `imports` and `annotations` are collected
 * along the whole chain so a persistence mapping cannot swallow the validators.
 */
export function resolveType(
  vocabulary: Map<string, DataTypeDefinition>,
  typeId: string,
  target: Target,
  seen: readonly string[] = [],
): ResolvedType {
  const definition = vocabulary.get(typeId);
  if (!definition) {
    throw new Error(`Unknown data type "${typeId}" — no base type and no plugin provides it`);
  }

  const resolved: ResolvedType = { type: '', imports: [], annotations: [] };

  for (const selector of selectorChain(target)) {
    const mapping = definition.mappings[selector];
    if (!mapping) continue;

    if (!resolved.type && mapping.type) resolved.type = mapping.type;
    if (!resolved.arrayTemplate && mapping.arrayTemplate)
      resolved.arrayTemplate = mapping.arrayTemplate;
    if (!resolved.optionalTemplate && mapping.optionalTemplate)
      resolved.optionalTemplate = mapping.optionalTemplate;

    for (const entry of mapping.imports ?? []) {
      if (!resolved.imports.includes(entry)) resolved.imports.push(entry);
    }
    for (const entry of mapping.annotations ?? []) {
      if (!resolved.annotations.includes(entry)) resolved.annotations.push(entry);
    }
    if (mapping.externalAnnotations) resolved.externalAnnotations = [...(resolved.externalAnnotations ?? []), ...mapping.externalAnnotations];
  }

  if (!resolved.type && definition.base && !seen.includes(typeId)) {
    // No mapping for this target: the refined type degrades to its base form instead of failing.
    const fallback = resolveType(vocabulary, definition.base, target, [...seen, typeId]);
    resolved.type = fallback.type;
    resolved.arrayTemplate ??= fallback.arrayTemplate;
    resolved.optionalTemplate ??= fallback.optionalTemplate;
    resolved.imports = [...new Set([...resolved.imports, ...fallback.imports])];
    resolved.annotations = [...new Set([...resolved.annotations, ...fallback.annotations])];
    resolved.externalAnnotations ??= fallback.externalAnnotations;
    if (resolved.type) resolved.fallback = { type: typeId, base: definition.base };
  }

  if (!resolved.type) {
    throw new Error(
      `Data type "${typeId}" has no mapping for ${target.language}+${target.framework}` +
        `${target.strategies.length > 0 ? `+${target.strategies.join('+')}` : ''}`,
    );
  }

  return resolved;
}
