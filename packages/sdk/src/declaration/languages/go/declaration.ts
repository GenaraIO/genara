import { CONSTRAINT_NAMES, type FieldConstraints } from '../../core/constraints.js';
import type { DeclarationField, ModelDeclarationSpec } from '../../core/render.js';
import { formatGoComment } from './literal.js';
import { buildGoExportedName, pickGoName } from './names.js';
import { GO_PREDECLARED } from './reserved.js';
import { GO_RULE_SETS, type GoHelper, type GoRuleField, type GoValueKind } from './rules.js';

/** Comments the spec holds beside the shape; the editor's preview has none. */
export type GoRenderOptions = {
  typeComment?: string;
  /** By spec field name. */
  fieldComments?: ReadonlyMap<string, string>;
};

/** A rendered declaration with what the file around it needs; `{TypeName}` is still a placeholder everywhere. */
export type GoDeclaration = {
  text: string;
  /** Module paths, an alias first where the package name differs from the path: `validation github.com/…/v4`. */
  imports: string[];
  helpers: GoHelper[];
  /** Package-level names it declares, the type first; two types may clash only in their pattern variables. */
  declares: string[];
  /** The struct-level check to register with go-playground/validator, if the type has one. */
  structCheck?: string;
  /** The type has a `Validate() error` method a handler calls after the bind. */
  validates: boolean;
};

const KINDS: Readonly<Record<string, GoValueKind>> = {
  string: 'text',
  int: 'integer',
  int8: 'integer',
  int16: 'integer',
  int32: 'integer',
  int64: 'integer',
  uint: 'integer',
  uint8: 'integer',
  uint16: 'integer',
  uint32: 'integer',
  uint64: 'integer',
  float32: 'float',
  float64: 'float',
  'decimal.Decimal': 'decimal',
  bool: 'bool',
  'time.Time': 'temporal',
  any: 'any',
};

// A Go type expression rather than a spec name: qualified, a slice, a map or a pointer.
const TYPE_EXPRESSION = /[.[\]*]/;
// A field name a struct tag carries as it is: no quote, backslash, backtick, comma or space, and not "-", which hides the field.
const WIRE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;
// The placeholders of a Go field line, replaced in one pass so a value that spells one stays as written.
const FIELD_PLACEHOLDER = /\{(name|type|value|optional|annotations)\}/g;
// A struct tag key whose value rendered empty, such as ` binding:""` on a field without rules.
const EMPTY_TAG = / [A-Za-z_][A-Za-z0-9_]*:""/g;
// A struct tag left with nothing in it.
const EMPTY_TAGS = / ``$/;
// A field line as gofmt aligns it: indent, name, type, and the tag or nothing.
const FIELD_CELLS = /^\t(\S+) (\S+)(?: (.+))?$/;

/** The Go type of one value and what it holds; a project type, named as the spec names it, gets its Go name. */
function readElement(field: DeclarationField): { element: string; kind: GoValueKind } {
  const type = field.resolved.type;
  const known = KINDS[type];
  if (known !== undefined) return { element: type, kind: known };
  if (TYPE_EXPRESSION.test(type) || GO_PREDECLARED.has(type)) return { element: type, kind: 'opaque' };
  return { element: buildGoExportedName(type, 'Type'), kind: field.resolved.isEnum === true ? 'opaque' : 'struct' };
}

/** The stored constraints the chosen style renders: what it left out stays in the spec and is listed, not drawn. */
function pickRenderedConstraints(field: DeclarationField): FieldConstraints {
  const skipped = new Set((field.constraints?.skipped ?? []).map((entry) => entry.name));
  const stored = field.stored ?? {};
  return Object.fromEntries(CONSTRAINT_NAMES.filter((name) => stored[name] !== undefined && !skipped.has(name)).map((name) => [name, stored[name]]));
}

type Line = { comment?: string; text: string };

/** Field lines with name and type padded the way gofmt aligns them; a comment line starts a new block. */
function alignFields(lines: readonly Line[]): string[] {
  const blocks: Line[][] = [];
  for (const line of lines) {
    if (line.comment !== undefined || blocks.length === 0) blocks.push([]);
    blocks.at(-1)!.push(line);
  }
  return blocks.flatMap((block) => {
    const cells = block.map((line) => FIELD_CELLS.exec(line.text));
    const nameWidth = Math.max(...cells.map((cell) => cell?.[1]!.length ?? 0));
    const typeWidth = Math.max(...cells.map((cell) => (cell?.[3] === undefined ? 0 : cell[2]!.length)));
    return block.flatMap((line, index) => {
      const cell = cells[index];
      const text =
        cell === null || cell === undefined
          ? line.text
          : cell[3] === undefined
            ? `\t${cell[1]!.padEnd(nameWidth)} ${cell[2]}`
            : `\t${cell[1]!.padEnd(nameWidth)} ${cell[2]!.padEnd(typeWidth)} ${cell[3]}`;
      return [...(line.comment === undefined ? [] : [`\t// ${line.comment}`]), text];
    });
  });
}

/**
 * A Go struct for the style `spec`, gofmt-clean. A single value is a pointer wherever a rule set checks presence, so
 * 0, false and "" still count as given; without rules only an optional, nullable or struct value is one. The wire name stays
 * the spec name; a name no struct tag can carry stops the run. The rule set the style's `strategy` names adds its
 * tag rules and its code after the struct.
 */
export function renderGoDeclaration(spec: ModelDeclarationSpec, fields: readonly DeclarationField[], options: GoRenderOptions = {}): GoDeclaration {
  const rules = GO_RULE_SETS[spec.strategy];
  const taken = new Set(rules?.reservedFields ?? []);
  const imports: string[] = [...(spec.imports ?? [])];
  const ruleFields: GoRuleField[] = [];
  const lines: Line[] = fields.map((field) => {
    if (!WIRE_NAME.test(field.name)) throw new Error(`field ${JSON.stringify(field.name)} is no name a Go struct tag can carry`);
    const { element, kind } = readElement(field);
    const goName = pickGoName(buildGoExportedName(field.name, 'Field'), taken);
    const required = field.isRequired && field.isNullable !== true;
    // A struct is a pointer too: two types holding each other by value are an invalid recursive type.
    const pointer = !field.isArray && element !== 'any' && (rules !== undefined || !required || kind === 'struct');
    const ruleField: GoRuleField = {
      goName,
      element,
      kind,
      isList: field.isArray,
      required,
      constraints: rules === undefined ? {} : pickRenderedConstraints(field),
    };
    ruleFields.push(ruleField);
    imports.push(...field.resolved.imports);
    const values: Record<string, string> = {
      name: goName,
      type: field.isArray ? `[]${element}` : pointer ? `*${element}` : element,
      value: field.name,
      optional: !field.isRequired && field.isNullable !== true ? (spec.optionalMarker ?? '') : '',
      annotations: (rules?.buildTagRules(ruleField) ?? []).join(','),
    };
    const text = spec.fieldLine.replace(FIELD_PLACEHOLDER, (_, key: string) => values[key]!).replace(EMPTY_TAG, '').replace(EMPTY_TAGS, '');
    const comment = formatGoComment(options.fieldComments?.get(field.name) ?? '');
    return { ...(comment === '' ? {} : { comment }), text };
  });

  const typeComment = formatGoComment(options.typeComment ?? '');
  const body = lines.length === 0 ? [spec.emptyBody] : alignFields(lines);
  const struct = [...(typeComment === '' ? [] : [`// {TypeName} ${typeComment}`]), spec.header, ...body, spec.footer].filter((part) => part !== '').join('\n');
  const code = rules?.renderCode(ruleFields) ?? { blocks: [], imports: [], helpers: [], declares: [] };
  return {
    text: [struct, ...code.blocks].join('\n\n'),
    imports: [...new Set([...imports, ...code.imports])],
    helpers: code.helpers,
    declares: ['{TypeName}', ...code.declares],
    ...(code.structCheck === undefined ? {} : { structCheck: code.structCheck }),
    validates: rules?.validates === true,
  };
}
