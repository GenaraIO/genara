import { PYTHON, PYTHON_LANGUAGE, renderProjectEnum, type EnumDefinition } from '@genara-io/plugin-sdk/declaration';
import type { Spec, SpecField } from './spec';

export type EnumPlan = { className: string; definition: EnumDefinition };

// Classes of `enum` the file imports, which the SDK does not list among the names an import takes.
const ENUM_BASES = ['IntEnum', 'StrEnum'];

/** `Status`, then `StatusEnum`, `StatusEnum2`: the way the enums of a database step aside too. */
function pickName(base: string, taken: Set<string>): string {
  let name = base;
  for (let count = 1; taken.has(name) || PYTHON.renameShadowingProperty?.(name) !== undefined; count++) name = count === 1 ? `${base}Enum` : `${base}Enum${count}`;
  taken.add(name);
  return name;
}

const buildSignature = (field: SpecField): string => JSON.stringify([field.name, field.enumId, field.enumValues]);

/**
 * The enum class of every field that has one, by field id. A field that allows only some of the values has a class of its
 * own: `Literal[Level.LOW]` would refuse the text "1" that a query, a path or a form brings.
 * Named over the whole project, so a class is called the same in every service.
 */
export function planEnums(spec: Spec): Map<string, EnumPlan> {
  const types = Object.values(spec.dataTypes).filter((dataType) => dataType.isPredefined !== true);
  // A field named like its own class would hide that class from the rest of the body.
  const taken = new Set([...ENUM_BASES, ...types.map((dataType) => PYTHON.typeName(dataType.name)), ...Object.values(spec.fields).map((field) => field.name)]);
  const whole = new Map(
    Object.entries(spec.enums)
      .sort(([, left], [, right]) => left.name.localeCompare(right.name))
      .map(([id, definition]): [string, EnumPlan] => [id, { className: pickName(PYTHON.className(definition.name, 'Enum'), taken), definition }]),
  );

  const plans = new Map<string, EnumPlan>();
  const narrowed = new Map<string, EnumPlan>();
  const findOwner = (field: SpecField): string => {
    const base = Object.values(spec.fields).find((other) => other.parentDataTypeId === field.inheritedFrom && buildSignature(other) === buildSignature(field));
    return base === undefined ? field.parentDataTypeId : base.parentDataTypeId;
  };
  const named = Object.entries(spec.fields)
    .filter(([, field]) => field.enumId !== undefined && whole.has(field.enumId))
    .map(([id, field]) => ({ id, field, owner: spec.dataTypes[findOwner(field)]?.name ?? '' }))
    .sort((left, right) => left.owner.localeCompare(right.owner) || left.field.name.localeCompare(right.field.name) || left.id.localeCompare(right.id));

  for (const { id, field, owner } of named) {
    const plan = whole.get(field.enumId!)!;
    const members = field.enumValues === undefined ? plan.definition.members : plan.definition.members.filter((member) => field.enumValues!.includes(member.value));
    if (members.length === plan.definition.members.length) {
      plans.set(id, plan);
      continue;
    }
    const key = JSON.stringify([owner, buildSignature(field)]);
    const own = narrowed.get(key) ?? { className: pickName(PYTHON.className(`${owner} ${field.name}`, 'Enum'), taken), definition: { ...plan.definition, members } };
    narrowed.set(key, own);
    plans.set(id, own);
  }
  return plans;
}

/** The class as the SDK writes it, with `StrEnum` for text: the FastAPI docs use it, and ruff refuses `(str, Enum)` (UP042). */
export function renderEnumClass({ className, definition }: EnumPlan): { statement: string; text: string } {
  const [statement, , , , ...body] = renderProjectEnum(definition, PYTHON_LANGUAGE)!.split('\n');
  const base = definition.kind === 'number' ? 'IntEnum' : 'StrEnum';
  if (statement !== `from enum import ${base === 'IntEnum' ? base : 'Enum'}`) throw new Error(`the SDK writes a Python enum in a way this plugin does not know: ${statement}`);
  return { statement: `from enum import ${base}`, text: [`class ${className}(${base}):`, ...body].join('\n') };
}
