import {
  declarationImports as importsFor,
  renderDeclaration as renderFor,
  TYPESCRIPT,
  TYPESCRIPT_BUILTINS,
  type DeclarationField,
  type ModelDeclarationSpec,
} from "@genara-io/plugin-sdk/declaration";
import type { PluginInput } from "./plugin-input";

// The renderer lives in the SDK so the preview in the frontend cannot drift from the export; the
// TypeScript profile is bound here, because that is what this template writes.
export {
  declarationSegments,
  fieldAnnotations,
  type DeclarationField,
  type DeclarationSegment,
  type ModelDeclarationSpec,
} from "@genara-io/plugin-sdk/declaration";

export const renderDeclaration = (
  spec: ModelDeclarationSpec,
  fields: readonly DeclarationField[],
): string => renderFor(spec, fields, TYPESCRIPT);

export const declarationImports = (
  spec: ModelDeclarationSpec,
  fields: readonly DeclarationField[],
): string[] => importsFor(spec, fields, TYPESCRIPT);

type TemplateDeclarations = {
  declarations: ModelDeclarationSpec[];
  defaultId: string;
};

// Cached: this is consulted once per data type and once per controller parameter, and a fresh
// read each time made a render O(file reads) in the size of the spec.
// What nestjs-prisma/template.json carried: the one extra shape and the fallback.
const DEFAULT_DECLARATION = "class-validator";
const TEMPLATE_DECLARATIONS: ModelDeclarationSpec[] = [
  {
    "id": "class-validator",
    "strategy": "class-validator",
    "header": "export class {TypeName} {",
    "footer": "}",
    "fieldLine": "{annotations}  {name}{optional}: {type};",
    "emptyBody": "",
    "annotationImport": "class-validator",
    "optionalMarker": "?",
    "arrayAnnotation": "IsArray",
    "optionalAnnotation": "ValidateIf",
    "optionalAnnotationArgument": "(_object, value) => value !== undefined",
    "nullishAnnotation": "IsOptional",
    "nullableTemplate": "{type} | null",
    "nullableAnnotation": "ValidateIf",
    "nullableAnnotationArgument": "(_object, value) => value !== null",
    "enumAnnotation": "IsEnum",
    "validation": "class-validator"
  }
];

let cached: TemplateDeclarations | null = null;

/**
 * The shapes this template can produce on its own: the built-in ones from the SDK, plus whatever
 * TEMPLATE_DECLARATIONS adds; the fallback is DEFAULT_DECLARATION.
 */
export function templateDeclarations(): TemplateDeclarations {
  if (cached) return cached;

  cached = {
    declarations: [...Object.values(TYPESCRIPT_BUILTINS), ...TEMPLATE_DECLARATIONS],
    defaultId: DEFAULT_DECLARATION,
  };

  return cached;
}

/**
 * The generator resolves the choice and hands it over per data type. Rendering standalone
 * (tests, run-mock) there is no input, so the template falls back to its own default.
 */
export function declarationFor(
  dataTypeId: string | undefined,
  input: Pick<PluginInput, "declarationByDataType"> = {},
  // Seam, not a caller-facing knob: templateDeclarations() caches its table, so a test cannot make the guard below fire.
  table: TemplateDeclarations = templateDeclarations(),
): ModelDeclarationSpec {
  const resolved = dataTypeId ? input.declarationByDataType?.[dataTypeId] : undefined;
  if (resolved) return resolved;

  const { declarations, defaultId } = table;
  const fallback = declarations.find((entry) => entry.id === defaultId);

  if (!fallback) {
    throw new Error(`the template has no declaration "${defaultId}"`);
  }

  return fallback;
}
