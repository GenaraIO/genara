import type { Target } from '../../spec.js';
import type { ConstraintMappings } from './constraints.js';
import type { DataTypeDefinition } from './vocabulary.js';
import type { EnumDefinition } from './enum.js';
import type { DeclarationField, ModelDeclarationSpec } from './render.js';

/**
 * Everything the renderer would otherwise have to assume about a language. One profile per
 * language ships with the SDK; a plugin adds selectors on top of it, never a new profile.
 */
export type LanguageProfile = {
  /** The `language` part of every selector this profile resolves, e.g. `typescript`. */
  id: string;
  label: string;
  /** The types a project has before any plugin contributes one. */
  vocabulary: readonly DataTypeDefinition[];
  /** Shapes the generator can produce without a validator plugin, keyed by style id. */
  builtins: Readonly<Record<string, ModelDeclarationSpec>>;
  /** Words the language will not accept as a name, whatever the position. */
  reservedWords: ReadonlySet<string>;
  /** The name of a field as this language writes it — quoted, escaped or left alone. */
  propertyName: (name: string) => string;
  /** An enum member's name where `propertyName` cannot quote one; its value keeps the original text. */
  memberName?: (name: string) => string;
  /** A project enum as this language declares it, members named by their label, values kept. */
  renderEnum: (definition: EnumDefinition) => string;
  /** The name of the declared type itself; a language may reject words a field name allows. */
  typeName: (name: string) => string;
  // The naming rules below turn any spec name into a valid identifier by the language's convention.
  // `prefix` leads a name that would start with a digit or be empty, e.g. `route` -> `route_2fa`.
  /** A class or other declared type: `order_line` -> `OrderLine`. */
  className: (name: string, prefix?: string) => string;
  /** A free function. */
  functionName: (name: string, prefix?: string) => string;
  /** A method; a language may allow a keyword here that a free function cannot take. */
  methodName: (name: string, prefix?: string) => string;
  /** A variable, a class attribute included. */
  variableName: (name: string, prefix?: string) => string;
  /** A function parameter; local to its function, so a language may allow a builtin name a variable cannot take. */
  parameterName: (name: string, prefix?: string) => string;
  /** A module or file name, without its extension. */
  moduleName: (name: string, prefix?: string) => string;
  /** `name` while `taken` lacks it, else the language's numbered form (`name_2`, `name2`); the result joins `taken`. */
  uniqueName: (name: string, taken: Set<string>) => string;
  /** Used when neither the type nor the declaration brings an arrayTemplate of its own. */
  arrayTemplate: string;
  /** One collected annotation on its own line; `{name}` is the annotation. */
  annotationLine: string;
  /** The same with an argument, e.g. `@IsEnum(Status)`; `{name}` and `{argument}` are filled in. */
  annotationCallLine: string;
  /** How the annotation package is imported; `{names}` and `{module}` are filled in. */
  annotationImportLine: string;
  /** A regular expression literal for a pattern that passed `findPatternProblem`. */
  regexLiteral: (pattern: string) => string;
  /** A string literal of `text`. */
  stringLiteral: (text: string) => string;
  /**
   * The attribute for a field whose name the language accepts but that breaks the class body,
   * or undefined; only a style with `aliasTemplate` renames, so the wire name survives.
   */
  renameShadowingProperty?: (name: string) => string | undefined;
  /** The attribute for a field name the language cannot take at all (a keyword), or undefined to keep it. */
  renameProperty?: (name: string) => string | undefined;
  /** Two data types collide when their keys match: same class or same file in the generated code. */
  buildTypeKey: (name: string) => string;
  /** Constraint mappings the language has before any plugin, like `vocabulary` for types. */
  constraintMappings: ConstraintMappings;
  /** Indent of one field line, for the annotations that sit above it. */
  indent: string;
  /**
   * The target this language renders for today. Provisional: framework and persistence belong to
   * the service, not the language — `targetOf()` in spec.ts is where that will come from.
   */
  target: (...strategies: string[]) => Target;
  /**
   * Renders the whole declaration where the line templates cannot, e.g. Go, which aligns its fields in
   * columns and carries the rules in struct tags. Absent: the templates render it.
   */
  renderDeclaration?: (spec: ModelDeclarationSpec, fields: readonly DeclarationField[]) => string;
};
