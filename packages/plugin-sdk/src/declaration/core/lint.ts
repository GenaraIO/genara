import { languageProfile } from '../languages/index.js';
import type { ModelDeclarationSpec } from './render.js';

// Static checks on a declaration: unknown placeholders render literally, a wrapper without
// `{type}` loses the field type, a header without the type name renders every model the same.

export type DeclarationLintIssue = {
  field: keyof ModelDeclarationSpec;
  severity: 'error' | 'warning';
  message: string;
};

// The placeholders each template field resolves; anything else is rendered as written.
export const DECLARATION_PLACEHOLDERS = {
  header: ['TypeName', 'typeName'],
  footer: ['TypeName', 'typeName'],
  fieldLine: ['annotations', 'name', 'type', 'optional', 'value'],
  emptyBody: [],
  arrayTemplate: ['type'],
  optionalTemplate: ['type'],
  schemaExpression: ['TypeName', 'typeName'],
  constraintTemplate: ['type', 'checks'],
  aliasTemplate: ['type', 'alias'],
  aliasConfig: [],
  nullableTemplate: ['type'],
  nullishTemplate: ['type'],
} as const satisfies Partial<Record<keyof ModelDeclarationSpec, readonly string[]>>;

// Placeholders a field cannot do without.
export const DECLARATION_REQUIRED = {
  fieldLine: ['name', 'type'],
  arrayTemplate: ['type'],
  optionalTemplate: ['type'],
  nullableTemplate: ['type'],
  nullishTemplate: ['type'],
  constraintTemplate: ['type', 'checks'],
  aliasTemplate: ['type', 'alias'],
} as const satisfies Partial<Record<keyof typeof DECLARATION_PLACEHOLDERS, readonly string[]>>;

const PLACEHOLDER = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

const placeholdersIn = (text: string): string[] =>
  [...text.matchAll(PLACEHOLDER)].map((match) => match[1] as string);

export function lintDeclaration(spec: ModelDeclarationSpec): DeclarationLintIssue[] {
  const issues: DeclarationLintIssue[] = [];

  for (const [key, known] of Object.entries(DECLARATION_PLACEHOLDERS)) {
    const field = key as keyof ModelDeclarationSpec;
    const allowed: readonly string[] = known;
    const text = spec[field];
    if (typeof text !== 'string') continue;

    for (const name of new Set(placeholdersIn(text))) {
      if (!allowed.includes(name)) {
        const hint = allowed.length > 0 ? `; ${field} knows ${allowed.map((a) => `{${a}}`).join(', ')}` : '';
        issues.push({
          field,
          severity: 'error',
          message: `{${name}} is not a placeholder and will be rendered literally${hint}`,
        });
      }
    }
  }

  for (const field of ['arrayTemplate', 'optionalTemplate', 'nullableTemplate', 'nullishTemplate'] as const) {
    const text = spec[field];
    if (typeof text === 'string' && !DECLARATION_REQUIRED[field].every((name) => text.includes(`{${name}}`))) {
      issues.push({ field, severity: 'error', message: `${field} must contain {type}, or the field type is lost` });
    }
  }

  const constraintTemplate = spec.constraintTemplate;
  if (
    typeof constraintTemplate === 'string' &&
    !DECLARATION_REQUIRED.constraintTemplate.every((name) => constraintTemplate.includes(`{${name}}`))
  ) {
    issues.push({ field: 'constraintTemplate', severity: 'error', message: 'constraintTemplate needs {type} and {checks}' });
  }

  const aliasTemplate = spec.aliasTemplate;
  if (typeof aliasTemplate === 'string' && !DECLARATION_REQUIRED.aliasTemplate.every((name) => aliasTemplate.includes(`{${name}}`))) {
    issues.push({ field: 'aliasTemplate', severity: 'error', message: 'aliasTemplate needs {type} and {alias}' });
  }

  const names: string[] = placeholdersIn(spec.fieldLine);
  if (!DECLARATION_REQUIRED.fieldLine.every((name) => names.includes(name))) {
    issues.push({ field: 'fieldLine', severity: 'error', message: 'fieldLine needs {name} and {type}' });
  }

  if (!/\{(TypeName|typeName)\}/.test(`${spec.header}\n${spec.footer}`)) {
    issues.push({ field: 'header', severity: 'warning', message: 'neither header nor footer names the type — every model renders the same' });
  }

  // A language that renders its declarations itself (Go: rules inside a struct tag) does not expand {annotations} to lines.
  const rendersLines = languageProfile(spec.language)?.renderDeclaration === undefined;
  if (rendersLines && spec.fieldLine.includes('{annotations}') && !spec.fieldLine.startsWith('{annotations}')) {
    issues.push({ field: 'fieldLine', severity: 'warning', message: '{annotations} expands to whole lines (each ending in a line break) — put it first, and the field’s indentation after it' });
  }

  const usesAnnotations =
    spec.fieldLine.includes('{annotations}') ||
    spec.arrayAnnotation !== undefined ||
    spec.optionalAnnotation !== undefined ||
    spec.nullableAnnotation !== undefined;
  if (usesAnnotations && !spec.annotationImport) {
    issues.push({ field: 'annotationImport', severity: 'warning', message: 'annotations are used but annotationImport is unset — they will not be imported' });
  }

  if (spec.validation === 'schema' && !spec.schemaExpression) {
    issues.push({ field: 'schemaExpression', severity: 'error', message: 'validation "schema" needs schemaExpression (the symbol the pipe receives)' });
  }

  return issues;
}
