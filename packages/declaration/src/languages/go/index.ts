import { pickFreeName } from '../../core/name-case.js';
import { formatEnumComment, type EnumDefinition } from '../../core/enum.js';
import type { LanguageProfile } from '../../core/profile.js';
import { GO_BUILTINS } from './builtin.js';
import { renderGoDeclaration } from './declaration.js';
import { formatGoComment, formatGoNumber, formatGoRegex, formatGoString } from './literal.js';
import { buildGoExportedName, buildGoFileName, buildGoUnexportedName, pickGoName } from './names.js';
import { GO_RESERVED_WORDS } from './reserved.js';
import { GO_VOCABULARY } from './vocabulary.js';

export { GO_BUILTINS, GO_WIRE_TAGS } from './builtin.js';
export { GO_VOCABULARY } from './vocabulary.js';
export { GO_INITIALISMS, GO_KEYWORDS, GO_PREDECLARED, GO_RESERVED_WORDS } from './reserved.js';
export { convertGoPattern, formatGoComment, formatGoFloat, formatGoNumber, formatGoRegex, formatGoString } from './literal.js';
export { buildGoExportedName, buildGoFileName, buildGoUnexportedName, pickGoName } from './names.js';
export { formatGoImports } from './format.js';
export { renderGoDeclaration, type GoDeclaration, type GoRenderOptions } from './declaration.js';
export {
  GO_DECIMAL_IMPORT,
  GO_HELPERS,
  GO_OZZO_CONSTRAINTS,
  GO_OZZO_IMPORT,
  GO_OZZO_IS_IMPORT,
  GO_RULE_SETS,
  GO_VALIDATOR_CONSTRAINTS,
  GO_VALIDATOR_IMPORT,
  type GoHelper,
  type GoRuleField,
  type GoRuleSet,
  type GoValueKind,
} from './rules.js';

export const GO_LANGUAGE = 'go';

// Provisional, like the TypeScript and Python ones: the framework belongs to the service.
export const GO_FRAMEWORK = 'gin';

/** Lines padded the way gofmt aligns `Name Type = value` in a const block; a comment line starts a new block. */
function alignConstants(lines: readonly { comment?: string; name: string; rest: string }[]): string[] {
  const blocks: (typeof lines)[number][][] = [];
  for (const line of lines) {
    if (line.comment !== undefined || blocks.length === 0) blocks.push([]);
    blocks.at(-1)!.push(line);
  }
  return blocks.flatMap((block) => {
    const width = Math.max(...block.map((line) => line.name.length));
    return block.flatMap((line) => [...(line.comment === undefined ? [] : [`\t// ${line.comment}`]), `\t${line.name.padEnd(width)} ${line.rest}`]);
  });
}

/** `type OrderStatus string` and a const block, each member prefixed with the type as Go names them: `OrderStatusPaid`. */
function renderEnum(definition: EnumDefinition): string {
  const typeName = buildGoExportedName(definition.name, 'Enum');
  const numeric = definition.kind === 'number';
  const base = !numeric ? 'string' : definition.members.every((member) => Number.isInteger(member.value)) ? 'int64' : 'float64';
  const comment = formatGoComment(formatEnumComment(definition.description) ?? '');
  const taken = new Set<string>();
  const members = definition.members.map((member) => {
    const memberComment = formatGoComment(formatEnumComment(member.description) ?? '');
    const name = pickGoName(`${typeName}${buildGoExportedName(member.name, 'Value')}`, taken);
    const value = typeof member.value === 'number' ? formatGoNumber(member.value) : formatGoString(member.value);
    return { ...(memberComment === '' ? {} : { comment: memberComment }), name, rest: `${typeName} = ${value}` };
  });
  return [
    ...(comment === '' ? [] : [`// ${typeName} ${comment}`]),
    `type ${typeName} ${base}`,
    ...(members.length === 0 ? [] : ['', `// The values of ${typeName}.`, 'const (', ...alignConstants(members), ')']),
  ].join('\n');
}

export const GO: LanguageProfile = {
  id: GO_LANGUAGE,
  label: 'Go',
  vocabulary: GO_VOCABULARY,
  builtins: GO_BUILTINS,
  reservedWords: GO_RESERVED_WORDS,
  // A struct field is exported, or encoding/json never sees it: `user_id` -> `UserID`. The json tag keeps the spec name.
  propertyName: (name) => buildGoExportedName(name, 'Field'),
  memberName: (name) => buildGoExportedName(name, 'Value'),
  typeName: (name) => buildGoExportedName(name, 'Type'),
  className: (name, prefix) => buildGoExportedName(name, prefix ?? 'Type'),
  functionName: (name, prefix) => buildGoExportedName(name, prefix ?? 'Func'),
  methodName: (name, prefix) => buildGoExportedName(name, prefix ?? 'Func'),
  variableName: buildGoUnexportedName,
  parameterName: buildGoUnexportedName,
  moduleName: buildGoFileName,
  buildTypeKey: (name) => buildGoExportedName(name, 'Type'),
  uniqueName: (name, taken) => pickFreeName(name, taken, (count) => `${name}${count}`),
  arrayTemplate: '[]{type}',
  // Go has no annotations; a rule set writes struct tag rules or code instead.
  annotationLine: '{name}',
  annotationCallLine: '{name}={argument}',
  annotationImportLine: '{module}',
  regexLiteral: formatGoRegex,
  stringLiteral: formatGoString,
  renderEnum,
  // Each validation library brings its own, in its plugin manifest.
  constraintMappings: {},
  indent: '\t',
  target: (...strategies) => ({ language: GO_LANGUAGE, framework: GO_FRAMEWORK, strategies: [...strategies] }),
  renderDeclaration: (spec, fields) => renderGoDeclaration(spec, fields).text,
};
