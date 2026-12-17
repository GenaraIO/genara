// This template is TypeScript + NestJS + Prisma, so it binds the SDK's language-free core to the
// TypeScript profile once, here. Library tables come from their plugins, never from the SDK.
import {
  buildVocabulary as buildFor,
  resolveType as resolveFor,
  TYPESCRIPT,
  TYPESCRIPT_VOCABULARY,
  type DataTypeDefinition,
  type TypeMappings,
} from "@genara-io/plugin-sdk/declaration";
import type { Target } from "@genara-io/plugin-sdk";
import type { ConstraintMappings } from "@genara-io/plugin-sdk/declaration";
import classValidatorDefaults from "./class-validator-defaults.json";

export type { Target } from "@genara-io/plugin-sdk";
export { selectorChain } from "@genara-io/plugin-sdk";
export {
  TEMPLATE_FRAMEWORK,
  TEMPLATE_ORM,
  TYPESCRIPT,
  type DataTypeDefinition,
  type ResolvedType,
  type TypeMapping,
  type TypeMappings,
  type TypeSemantics,
} from "@genara-io/plugin-sdk/declaration";

export const TEMPLATE_LANGUAGE = TYPESCRIPT.id;

/** The types this template starts from, before any plugin contributes one. */
export const CORE_VOCABULARY: readonly DataTypeDefinition[] = TYPESCRIPT_VOCABULARY;

export const targetFor = (...strategies: string[]): Target => TYPESCRIPT.target(...strategies);

export const TEMPLATE_TARGET: Target = targetFor("class-validator");

// The default class-validator style renders without that plugin installed: its manifest's tables, copied, since a plugin
// imports no other plugin. tests/class-validator-mappings.test.ts holds the copy equal to the manifest.
const CLASS_VALIDATOR_MAPPINGS = classValidatorDefaults.typeMappings as TypeMappings;
export const CLASS_VALIDATOR_CONSTRAINTS = classValidatorDefaults.constraintMappings as ConstraintMappings;

/** Defaults below what the installed plugins contribute, per key and selector; an installed plugin's selector wins. */
export function mergeSelectorTables<Entry>(
  defaults: Record<string, Record<string, Entry>>,
  contributed: Record<string, Record<string, Entry>>,
): Record<string, Record<string, Entry>> {
  const merged = { ...defaults };
  for (const [key, bySelector] of Object.entries(contributed)) merged[key] = { ...merged[key], ...bySelector };
  return merged;
}

export const buildVocabulary = (
  contributed: DataTypeDefinition[] = [],
  mappings: TypeMappings = {},
): Map<string, DataTypeDefinition> =>
  buildFor(TYPESCRIPT_VOCABULARY, contributed, mergeSelectorTables(CLASS_VALIDATOR_MAPPINGS, mappings));

export const resolveType = (
  vocabulary: Map<string, DataTypeDefinition>,
  typeId: string,
  target: Target = TEMPLATE_TARGET,
) => resolveFor(vocabulary, typeId, target);
