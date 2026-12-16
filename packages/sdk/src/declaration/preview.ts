import type { LanguageProfile } from './core/profile.js';
import type { EnumDefinition } from './core/enum.js';
import type { ModelDeclarationSpec } from './core/render.js';
import type { DataTypeDefinition } from './core/vocabulary.js';
import type { ConstraintMappings } from './core/constraints.js';
import type { DeclarationNotice } from './core/notices.js';
import {
  collectConstraintIssues,
  collectFieldNotices,
  collectConstraintMappings,
  declarationVocabulary as vocabularyOf,
  modelDeclarationFor as declarationOf,
  renderModelDeclaration,
  type DeclarationContributor,
  type FieldConstraintIssues,
  type PreviewField,
  type PreviewStyleRef,
} from './core/preview.js';
import { DEFAULT_LANGUAGE, LANGUAGE_PROFILES, languageProfile } from './languages/index.js';

/** Style ids the SDK renders without a plugin, for one language. */
export const builtinDeclarationStyleIds = (language: string = DEFAULT_LANGUAGE): string[] =>
  Object.keys(LANGUAGE_PROFILES[language]?.builtins ?? {});

export const isBuiltinDeclarationStyle = (
  style: string,
  language: string = DEFAULT_LANGUAGE,
): boolean => style in (LANGUAGE_PROFILES[language]?.builtins ?? {});

/** The model shapes (not enum spellings) a language renders without a plugin, e.g. `struct` for Go. */
export const builtinModelStyleIds = (language: string): string[] =>
  Object.entries(LANGUAGE_PROFILES[language]?.builtins ?? {})
    .filter(([, spec]) => spec.kind !== 'enum')
    .map(([id]) => id);

/**
 * The language whose built-in model shape this is: model ids are unique across languages, so the stored id alone
 * names it. Undefined for an enum spelling, which every language renders its own way, and for an unknown id.
 */
export const findBuiltinLanguage = (style: string): string | undefined =>
  Object.keys(LANGUAGE_PROFILES).find((language) => builtinModelStyleIds(language).includes(style));

export const builtinDeclaration = (
  style: string,
  language: string = DEFAULT_LANGUAGE,
): ModelDeclarationSpec | undefined => LANGUAGE_PROFILES[language]?.builtins[style];

/**
 * The declaration a chosen style renders, with the language profile that renders it. A plugin's
 * declaration names its own language; a built-in belongs to the one asked for.
 */
export function resolveDeclaration(
  ref: PreviewStyleRef,
  contributors: readonly DeclarationContributor[],
  language: string = DEFAULT_LANGUAGE,
): { spec: ModelDeclarationSpec; profile: LanguageProfile } | undefined {
  const builtins = LANGUAGE_PROFILES[language]?.builtins ?? {};
  const spec = declarationOf(ref, contributors, builtins);
  if (!spec) return undefined;

  const profile = languageProfile(spec.language ?? language);
  return profile ? { spec, profile } : undefined;
}

/** The vocabulary that declaration resolves against: its language's types plus the plugins'. */
export const declarationVocabulary = (
  profile: LanguageProfile,
  contributors: readonly DeclarationContributor[],
): Map<string, DataTypeDefinition> => vocabularyOf(profile.vocabulary, contributors);

/** The constraint mappings that declaration renders with: its language's plus the plugins'. */
export const declarationConstraintMappings = (
  profile: LanguageProfile,
  contributors: readonly DeclarationContributor[],
): ConstraintMappings => collectConstraintMappings(profile.constraintMappings, contributors);

// A preview without a language renders a built-in model shape in its own language, a plugin style in the plugin's.
const pickPreviewLanguage = (ref: PreviewStyleRef, language: string | undefined): string | undefined =>
  language ?? (ref.kind === 'builtin' ? findBuiltinLanguage(ref.style) : undefined);

/**
 * One call for a caller that just wants the code: resolve the style, build the vocabulary, render.
 * Returns undefined when nothing declares that style; throws what the export would throw.
 */
export function previewDeclaration(input: {
  ref: PreviewStyleRef;
  contributors: readonly DeclarationContributor[];
  name: string;
  fields: readonly PreviewField[];
  language?: string;
}): string | undefined {
  const resolved = resolveDeclaration(input.ref, input.contributors, pickPreviewLanguage(input.ref, input.language));
  if (!resolved) return undefined;

  const { spec, profile } = resolved;
  return renderModelDeclaration(
    spec,
    input.name,
    input.fields,
    declarationVocabulary(profile, input.contributors),
    profile,
    declarationConstraintMappings(profile, input.contributors),
  );
}

/** The same inputs as `previewDeclaration`; lists the stored constraints that style leaves out. */
export function previewConstraintIssues(input: {
  ref: PreviewStyleRef;
  contributors: readonly DeclarationContributor[];
  fields: readonly PreviewField[];
  language?: string;
}): FieldConstraintIssues[] {
  const resolved = resolveDeclaration(input.ref, input.contributors, pickPreviewLanguage(input.ref, input.language));
  if (!resolved) return [];

  const { spec, profile } = resolved;
  return collectConstraintIssues(
    spec,
    input.fields,
    declarationVocabulary(profile, input.contributors),
    profile,
    declarationConstraintMappings(profile, input.contributors),
  );
}

/** The same inputs as `previewDeclaration`; lists what the style renders other than the spec says. */
export function previewDeclarationNotices(input: {
  ref: PreviewStyleRef;
  contributors: readonly DeclarationContributor[];
  fields: readonly PreviewField[];
  language?: string;
}): DeclarationNotice[] {
  const resolved = resolveDeclaration(input.ref, input.contributors, pickPreviewLanguage(input.ref, input.language));
  if (!resolved) return [];

  const { spec, profile } = resolved;
  return collectFieldNotices(
    spec,
    input.fields,
    declarationVocabulary(profile, input.contributors),
    profile,
    declarationConstraintMappings(profile, input.contributors),
  );
}

/** A project enum as the given language declares it; undefined for a language the SDK does not render. */
export const renderProjectEnum = (definition: EnumDefinition, language: string = DEFAULT_LANGUAGE): string | undefined =>
  LANGUAGE_PROFILES[language]?.renderEnum(definition);
