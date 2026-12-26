import { applyCase, type NameCase } from './name-case.js';
import type { LanguageProfile } from './profile.js';
import type { FieldConstraints, ResolvedConstraints } from './constraints.js';
import type { ResolvedType } from './vocabulary.js';

/**
 * The shape of a generated model, independent of language and validator. Placeholders:
 * `{TypeName}`/`{typeName}` in header and footer, `{name}`/`{value}`/`{type}`/`{optional}`/`{annotations}`
 * in fieldLine. Structurally the same object a manifest carries as `contributes.modelDeclaration`.
 */
export type ModelDeclarationSpec = {
  id: string;
  /** Selector the type expressions live under, e.g. `class-validator` or `zod`. Empty = bare. */
  strategy: string;
  /** Which language profile renders it; absent means the host's default. */
  language?: string;
  /** First line(s). Placeholders: `{TypeName}`, `{typeName}`. */
  header: string;
  /** Last line(s), may be empty. Placeholders: `{TypeName}`, `{typeName}`. */
  footer: string;
  /** One line per field, indentation included. Needs `{name}` and `{type}`; also `{optional}`, and `{annotations}` first (it expands to whole lines). */
  fieldLine: string;
  /** Rendered instead of the fields when the type has none (e.g. `    pass`). No placeholders. */
  emptyBody: string;
  imports?: string[];
  /** Package the collected annotations are imported from, if the style uses annotations. */
  annotationImport?: string;
  /** Inserted at `{optional}` for optional fields, e.g. `?`. */
  optionalMarker?: string;
  /** Wraps an array field's type; needs `{type}`, e.g. `z.array({type})`. */
  arrayTemplate?: string;
  /** Wraps an optional field's type; needs `{type}`, e.g. `{type}.optional()`. */
  optionalTemplate?: string;
  /** Annotations added per field rather than per type. */
  arrayAnnotation?: string;
  optionalAnnotation?: string;
  /** The argument of `optionalAnnotation`, e.g. `(_object, value) => value !== undefined`. Absent means none. */
  optionalAnnotationArgument?: string;
  /** Replaces `optionalAnnotation` for a field that may be absent and null, e.g. `IsOptional`, which lets both pass. */
  nullishAnnotation?: string;
  /** Added to a field whose type is a project enum, with the enum as its argument, e.g. `IsEnum`. */
  enumAnnotation?: string;
  /** What the style declares; `enum` makes a field of this type validate with the referencing style's `enumAnnotation`. */
  kind?: 'enum';
  /** How `{name}` is written; absent keeps the field name as typed. */
  nameCase?: NameCase;
  /** How `{value}` is written, quote-escaped; absent follows `nameCase`. */
  valueCase?: NameCase;
  /** How the generated shape is validated at runtime; "none" means it is not. */
  validation?: 'class-validator' | 'schema' | 'none';
  /** For "schema": the exported symbol the pipe receives, may use `{typeName}`. */
  schemaExpression?: string;
  /** Wraps a type with its constraint checks; needs `{type}` and `{checks}`, e.g. `{type}{checks}`. */
  constraintTemplate?: string;
  /** Joins the checks inside `{checks}`; absent means `, `. */
  constraintSeparator?: string;
  /**
   * Wraps the type of a field the language renames (`profile.renameShadowingProperty`) so it keeps
   * its spec name on the wire; needs `{type}` and `{alias}`, e.g. `Annotated[{type}, Field(alias={alias})]`.
   * Without it such a field keeps its name.
   */
  aliasTemplate?: string;
  /** Import lines an aliased field needs, added only when one is rendered. */
  aliasImports?: string[];
  /** Line(s) that open the body once a field is aliased, e.g. pydantic's `model_config`. No placeholders. */
  aliasConfig?: string;
  /** Wraps the type of a field that may be null; needs `{type}`, e.g. `{type} | null`. Applied before the optional template. */
  nullableTemplate?: string;
  /** Replaces both for a field that may be absent and null; needs `{type}`, e.g. `{type}.nullish()`. */
  nullishTemplate?: string;
  /** Added to a required field that may be null, e.g. `ValidateIf`; an optional one gets `nullishAnnotation`, else `optionalAnnotation`. */
  nullableAnnotation?: string;
  /** The argument of `nullableAnnotation`, e.g. `(_object, value) => value !== null`. Absent means none. */
  nullableAnnotationArgument?: string;
};

export type DeclarationField = {
  name: string;
  isArray: boolean;
  isRequired: boolean;
  /** The value may be null; absent means it may not. */
  isNullable?: boolean;
  resolved: ResolvedType;
  /** The field's constraints as this style renders them; absent = none stored. */
  constraints?: ResolvedConstraints;
  /** The constraints as the spec stores them, for a profile that renders the declaration itself. */
  stored?: FieldConstraints;
};

const applyChecks = (spec: ModelDeclarationSpec, type: string, checks: readonly string[]): string =>
  checks.length === 0 || !spec.constraintTemplate
    ? type
    : spec.constraintTemplate
        .replaceAll('{type}', type)
        .replaceAll('{checks}', checks.join(spec.constraintSeparator ?? ', '));

/** `{type} | None = None` -> `{type} | None` and ` = None`: an alias wraps the type, never the default. */
const splitDefault = (template: string): [string, string] => {
  const index = template.indexOf(' = ');
  return index < 0 ? [template, ''] : [template.slice(0, index), template.slice(index)];
};

const isNullableField = (spec: ModelDeclarationSpec, field: DeclarationField): boolean =>
  field.isNullable === true && spec.kind !== 'enum';

function typeExpression(
  spec: ModelDeclarationSpec,
  field: DeclarationField,
  profile: LanguageProfile,
  alias?: string,
): string {
  const constraints = field.constraints;
  let type = constraints?.itemType?.replaceAll('{type}', field.resolved.type) ?? field.resolved.type;
  const arrayTemplate = field.resolved.arrayTemplate ?? spec.arrayTemplate ?? profile.arrayTemplate;
  const nullable = isNullableField(spec, field);
  const nullish = nullable && !field.isRequired && spec.nullishTemplate !== undefined;
  const presenceTemplate = field.isRequired ? undefined : nullish ? spec.nullishTemplate : (field.resolved.optionalTemplate ?? spec.optionalTemplate);

  type = applyChecks(spec, type, constraints?.itemChecks ?? []);
  if (field.isArray) type = arrayTemplate.replaceAll('{type}', type);
  type = applyChecks(spec, type, constraints?.listChecks ?? []);
  if (nullable && !nullish && spec.nullableTemplate !== undefined) type = spec.nullableTemplate.replaceAll('{type}', type);
  if (alias === undefined || spec.aliasTemplate === undefined) {
    return presenceTemplate === undefined ? type : presenceTemplate.replaceAll('{type}', type);
  }
  const [presenceType, presenceDefault] = splitDefault(presenceTemplate ?? '{type}');
  type = presenceType.replaceAll('{type}', type);
  const aliased = spec.aliasTemplate.replaceAll('{type}', type).replaceAll('{alias}', profile.stringLiteral(alias));
  return `${aliased}${presenceDefault}`;
}

/** How a field is named in the generated code, and whether its spec name survives on the wire. */
export type FieldNaming = {
  /** The name written into the declaration, quoted if the language needs it. */
  attribute: string;
  /** The spec name the style keeps on the wire through `aliasTemplate`; absent when nothing is aliased. */
  alias?: string;
  /** The name changed and the style has no alias for it: the wire name is the new one. */
  renamed: boolean;
};

/**
 * The language renames a field it cannot keep (`profile.renameProperty`), and one that would shadow a
 * name the class body needs when the style can alias it back. A changed case renames as well.
 */
export function resolveFieldNaming(spec: ModelDeclarationSpec, name: string, profile: LanguageProfile): FieldNaming {
  const cased = applyCase(name, spec.nameCase);
  if (spec.kind === 'enum') return { attribute: (profile.memberName ?? profile.propertyName)(cased), renamed: false };

  const shadow = spec.aliasTemplate === undefined ? undefined : profile.renameShadowingProperty?.(cased);
  const identifier = profile.renameProperty?.(cased) ?? shadow ?? cased;
  const attribute = identifier === cased ? profile.propertyName(cased) : identifier;
  if (identifier === name) return { attribute, renamed: false };
  return spec.aliasTemplate === undefined ? { attribute, renamed: true } : { attribute, alias: name, renamed: false };
}

export function fieldAnnotations(
  spec: ModelDeclarationSpec,
  field: DeclarationField,
): string[] {
  const annotations = [...field.resolved.annotations];

  if (field.resolved.isEnum && spec.enumAnnotation) annotations.push(spec.enumAnnotation);
  if (field.isArray && spec.arrayAnnotation) annotations.push(spec.arrayAnnotation);
  const absent = isNullableField(spec, field) ? (spec.nullishAnnotation ?? spec.optionalAnnotation) : spec.optionalAnnotation;
  if (!field.isRequired && absent) annotations.push(absent);
  if (field.isRequired && isNullableField(spec, field) && spec.nullableAnnotation) annotations.push(spec.nullableAnnotation);

  return annotations;
}

/** Import lines the file needs: the style's own, the annotation package, then the types'. */
export function declarationImports(
  spec: ModelDeclarationSpec,
  fields: readonly DeclarationField[],
  profile: LanguageProfile,
): string[] {
  const statements = [...(spec.imports ?? [])];
  const annotations = new Set<string>();

  const aliasImports = fields.some((field) => resolveFieldNaming(spec, field.name, profile).alias !== undefined)
    ? (spec.aliasImports ?? [])
    : [];
  for (const statement of aliasImports) if (!statements.includes(statement)) statements.push(statement);
  for (const field of fields) {
    for (const annotation of fieldAnnotations(spec, field)) annotations.add(annotation);
    for (const annotation of field.constraints?.annotations ?? []) annotations.add(annotation.name);
    for (const statement of [...field.resolved.imports, ...(field.constraints?.imports ?? [])]) {
      if (!statements.includes(statement)) statements.push(statement);
    }
  }

  if (spec.annotationImport && annotations.size > 0) {
    statements.unshift(
      profile.annotationImportLine
        .replaceAll('{names}', [...annotations].join(', '))
        .replaceAll('{module}', spec.annotationImport),
    );
  }

  return statements;
}

// Each backslash and single quote gets a backslash: `{value}` sits inside single quotes in every built-in line.
const escapeQuoted = (value: string): string => value.replace(/[\\']/g, (character) => `\\${character}`);

// class-validator checks a list as one value unless told `each`; these decorators take their own options before that.
const OPTIONS_FIRST: Record<string, string> = { IsNumber: '{}', IsEmail: '{}', IsUrl: '{}', IsDecimal: '{}', IsDateString: '{}', IsUUID: 'undefined' };

/** The arguments that make the check of a type look at every entry of a list. */
function buildEachArgument(field: DeclarationField, annotation: string, spec: ModelDeclarationSpec): string | undefined {
  if (!field.isArray || spec.validation !== 'class-validator' || !field.resolved.annotations.includes(annotation)) return undefined;
  const options = OPTIONS_FIRST[annotation];
  return options ? `${options}, { each: true }` : '{ each: true }';
}

// The enum annotation names the enum it checks against, the optional and the nullable one take their own argument, a list its `each`; the rest take none.
function formatAnnotation(
  spec: ModelDeclarationSpec,
  field: DeclarationField,
  annotation: string,
  profile: LanguageProfile,
): string {
  const call = (argument: string) => profile.annotationCallLine.replaceAll('{name}', annotation).replaceAll('{argument}', argument);
  if (field.resolved.isEnum && annotation === spec.enumAnnotation) return call(field.isArray && spec.validation === 'class-validator' ? `${field.resolved.type}, { each: true }` : field.resolved.type);
  // One name may serve both, such as ValidateIf: the field says which it is.
  const isNullish = isNullableField(spec, field) && spec.nullishAnnotation !== undefined;
  const argument = field.isRequired
    ? annotation === spec.nullableAnnotation ? spec.nullableAnnotationArgument : undefined
    : annotation === spec.optionalAnnotation && !isNullish ? spec.optionalAnnotationArgument : undefined;
  const own = argument ?? buildEachArgument(field, annotation, spec);
  if (own !== undefined) return call(own);
  return profile.annotationLine.replaceAll('{name}', annotation);
}

/**
 * Leaves `{TypeName}`/`{typeName}` in place: the generator resolves them through genarajs'
 * pascalCase/camelCase so the generated file keeps its anchor groups. A caller that only wants
 * the finished text (the preview) substitutes them itself.
 */
export function renderDeclaration(
  spec: ModelDeclarationSpec,
  fields: readonly DeclarationField[],
  profile: LanguageProfile,
): string {
  if (profile.renderDeclaration) return profile.renderDeclaration(spec, fields);
  const lines = fields.map((field) => {
    const constraintLines = (field.constraints?.annotations ?? []).map((annotation) =>
      profile.annotationCallLine.replaceAll('{name}', annotation.name).replaceAll('{argument}', annotation.argument),
    );
    const externalLines = (field.resolved.externalAnnotations ?? []).map((annotation) =>
      profile.annotationCallLine.replaceAll('{name}', annotation.name).replaceAll('{argument}', annotation.argument),
    );
    const annotations = [
      ...externalLines,
      ...fieldAnnotations(spec, field).map((annotation) => formatAnnotation(spec, field, annotation, profile)),
      ...constraintLines,
    ]
      .map((line) => `${profile.indent}${line}\n`)
      .join('');

    const value = applyCase(field.name, spec.valueCase ?? spec.nameCase);
    const naming = resolveFieldNaming(spec, field.name, profile);
    return spec.fieldLine
      .replaceAll('{annotations}', annotations)
      .replaceAll('{name}', naming.attribute)
      .replaceAll('{value}', escapeQuoted(value))
      .replaceAll('{type}', typeExpression(spec, field, profile, naming.alias))
      .replaceAll('{optional}', field.isRequired ? '' : (spec.optionalMarker ?? ''));
  });

  const aliased = spec.aliasConfig !== undefined && fields.some((field) => resolveFieldNaming(spec, field.name, profile).alias !== undefined);
  const body = [...(aliased ? [spec.aliasConfig] : []), ...lines].join('\n') || spec.emptyBody;

  return [spec.header, body, spec.footer].filter((part) => part !== '').join('\n');
}

export type DeclarationSegment = { text: string } | { placeholder: 'TypeName' | 'typeName' };

/** Splits rendered code into literal text and the two type-name placeholders. */
export function declarationSegments(rendered: string): DeclarationSegment[] {
  const segments: DeclarationSegment[] = [];
  const pattern = /\{(TypeName|typeName)\}/g;
  let cursor = 0;

  for (let match = pattern.exec(rendered); match; match = pattern.exec(rendered)) {
    if (match.index > cursor) {
      segments.push({ text: rendered.slice(cursor, match.index) });
    }
    segments.push({ placeholder: match[1] as 'TypeName' | 'typeName' });
    cursor = match.index + match[0].length;
  }

  if (cursor < rendered.length) segments.push({ text: rendered.slice(cursor) });

  return segments;
}
