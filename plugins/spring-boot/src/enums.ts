import { buildTypeName, formatCommentText, formatStringLiteral } from './java';
import type { Spec, SpecField } from './render';

export type SpecEnum = { name: string; description?: string; kind: 'string' | 'number'; members: { name: string; value: string | number; description?: string }[] };

// Classes the generated code imports or finds in java.lang: an enum of that name would hide them.
const TAKEN_CLASSES = [
  'AllowedValues', 'BigDecimal', 'Boolean', 'DecimalMax', 'DecimalMin', 'Double', 'Email', 'Enum', 'HttpStatus', 'Integer', 'JsonProperty', 'List', 'LocalDate', 'Long', 'Map', 'ModelEnum', 'ModelEnumBinding',
  'BindParam', 'NotNull', 'Object', 'Override', 'Pattern', 'Record', 'Size', 'String', 'UUID', 'Valid',
];

/** The class of every enum of the project; one that shares its name with a record or a class of the generated code gets a suffix. */
export function buildEnumNames(spec: Spec): Map<string, string> {
  const taken = new Set([...TAKEN_CLASSES, ...Object.values(spec.dataTypes).filter((type) => type.isPredefined !== true).map((type) => buildTypeName(type.name))]);
  const names = new Map<string, string>();
  for (const [id, { name }] of Object.entries(spec.enums ?? {}).sort(([, left], [, right]) => (left.name < right.name ? -1 : 1))) {
    const base = buildTypeName(name);
    let unique = base;
    for (let count = 1; taken.has(unique); count++) unique = `${base}Enum${count === 1 ? '' : count}`;
    taken.add(unique);
    names.set(id, unique);
  }
  return names;
}

/** The enum of a field, or undefined for one that has none. */
export const findEnum = (spec: Spec, field: SpecField): SpecEnum | undefined => (field.enumId === undefined ? undefined : spec.enums?.[field.enumId]);

/** `@AllowedValues({"open"})` for a field that takes only some of the values. */
export const buildNarrowing = (definition: SpecEnum, field: SpecField): string | undefined => {
  const narrowed = field.enumValues === undefined ? [] : definition.members.map(({ value }) => value).filter((value) => !field.enumValues!.includes(value));
  return narrowed.length === 0 ? undefined : `@AllowedValues({${field.enumValues!.map((value) => formatStringLiteral(String(value))).join(', ')}})`;
};

// A lower-case letter or digit followed by a capital marks where the next word starts.
const CAMEL_BREAK = /([a-z0-9])([A-Z])/g;
// Runs of everything a constant cannot hold.
const SEPARATORS = /[^A-Z0-9]+/g;
// An underscore at either end, left by a separator there.
const OUTER_UNDERSCORES = /^_|_$/g;
// A digit in front, which no Java identifier may have.
const LEADING_DIGIT = /^[0-9]/;

/** IN_TRANSIT for "In transit"; a second member of the same spelling is IN_TRANSIT_2, as the SDK numbers them. */
function buildConstantNames(members: SpecEnum['members']): string[] {
  const taken = new Set<string>();
  return members.map(({ name }) => {
    const constant = name.replace(CAMEL_BREAK, '$1_$2').toUpperCase().replace(SEPARATORS, '_').replace(OUTER_UNDERSCORES, '');
    const base = constant === '' ? 'VALUE' : LEADING_DIGIT.test(constant) ? `VALUE_${constant}` : constant;
    let unique = base;
    for (let count = 2; taken.has(unique); count++) unique = `${base}_${count}`;
    taken.add(unique);
    return unique;
  });
}

const INT_MAX = 2 ** 31 - 1;

function renderEnum(definition: SpecEnum, className: string, packageName: string): string {
  const { kind, members, description } = definition;
  const isLong = members.some(({ value }) => Math.abs(Number(value)) > INT_MAX);
  const type = kind === 'string' ? 'String' : isLong ? 'long' : 'int';
  const constants = buildConstantNames(members);
  const lines = members.map((member, index) => {
    const value = kind === 'string' ? formatStringLiteral(String(member.value)) : `${member.value}${isLong ? 'L' : ''}`;
    return `${member.description ? `  /** ${formatCommentText(member.description)} */\n` : ''}  ${constants[index]}(${value})`;
  });
  return `package ${packageName}.enums;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonValue;

${description ? `/** ${formatCommentText(description)} */\n` : ''}public enum ${className} implements ModelEnum {
${lines.join(',\n')};

  private final ${type} value;

  ${className}(${type} value) {
    this.value = value;
  }

  @JsonCreator
  public static ${className} fromValue(${type} value) {
    return ModelEnum.find(values(), ${kind === 'string' ? 'value' : 'String.valueOf(value)'});
  }

  @JsonValue
  public ${type} getValue() {
    return value;
  }

  @Override
  public String toString() {
    return ${kind === 'string' ? 'value' : 'String.valueOf(value)'};
  }
}
`;
}

const renderModelEnum = (packageName: string): string => `package ${packageName}.enums;

import java.util.Arrays;

/** An enum whose values have a spelling of their own: that one enters and leaves the service, never the name of the constant. */
public interface ModelEnum {

  /** The value as it is sent. */
  @Override
  String toString();

  static <E extends ModelEnum> E find(E[] constants, String value) {
    for (E constant : constants) {
      if (constant.toString().equals(value)) return constant;
    }
    throw new IllegalArgumentException("not one of " + Arrays.toString(constants));
  }
}
`;

const renderBinding = (packageName: string, classNames: string[]): string => `package ${packageName}.enums;

import java.beans.PropertyEditorSupport;
import java.util.List;
import org.springframework.core.convert.converter.Converter;
import org.springframework.core.convert.converter.ConverterFactory;
import org.springframework.web.bind.WebDataBinder;
import org.springframework.web.bind.annotation.ControllerAdvice;
import org.springframework.web.bind.annotation.InitBinder;

/** Reads an enum from a path, a query, a header or a form by its value; Spring alone goes by the name of the constant. */
@ControllerAdvice
class ModelEnumBinding implements ConverterFactory<String, ModelEnum> {
  private static final List<Class<? extends ModelEnum>> TYPES = List.of(${classNames.map((name) => `${name}.class`).join(', ')});

  @Override
  public <E extends ModelEnum> Converter<String, E> getConverter(Class<E> type) {
    return text -> ModelEnum.find(type.getEnumConstants(), text);
  }

  /** Where the converter refuses a text, Spring still tries it as the name of a constant, unless the type has an editor. */
  @InitBinder
  void registerEditors(WebDataBinder binder) {
    for (Class<? extends ModelEnum> type : TYPES) {
      binder.registerCustomEditor(type, new PropertyEditorSupport() {
        @Override
        public void setAsText(String text) {
          setValue(ModelEnum.find(type.getEnumConstants(), text));
        }
      });
    }
  }
}
`;

const renderAllowedValues = (packageName: string): string => `package ${packageName}.enums;

import jakarta.validation.Constraint;
import jakarta.validation.ConstraintValidator;
import jakarta.validation.ConstraintValidatorContext;
import jakarta.validation.Payload;
import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;
import java.util.List;

/** Lets only some values of an enum pass. */
@Constraint(validatedBy = AllowedValues.Validator.class)
@Target({ElementType.FIELD, ElementType.METHOD, ElementType.PARAMETER, ElementType.TYPE_USE})
@Retention(RetentionPolicy.RUNTIME)
public @interface AllowedValues {
  String[] value();

  String message() default "must be one of {value}";

  Class<?>[] groups() default {};

  Class<? extends Payload>[] payload() default {};

  class Validator implements ConstraintValidator<AllowedValues, ModelEnum> {
    private List<String> allowed;

    @Override
    public void initialize(AllowedValues annotation) {
      allowed = List.of(annotation.value());
    }

    @Override
    public boolean isValid(ModelEnum value, ConstraintValidatorContext context) {
      return value == null || allowed.contains(value.toString());
    }
  }
}
`;

/** The files of the package `enums` for the fields a service reads or sends, by name; `bound` are those it reads from anything but JSON. */
export function enumFiles(spec: Spec, fields: SpecField[], bound: SpecField[], packageName: string): [string, string][] {
  const names = buildEnumNames(spec);
  const listIds = (entries: SpecField[]): string[] => [...new Set(entries.flatMap((field) => (findEnum(spec, field) === undefined ? [] : [field.enumId!])))];
  const used = listIds(fields);
  if (used.length === 0) return [];
  const boundNames = listIds(bound).map((id) => names.get(id)!).sort();
  const isNarrowed = fields.some((field) => {
    const definition = findEnum(spec, field);
    return definition !== undefined && buildNarrowing(definition, field) !== undefined;
  });
  return [
    ...used.map((id): [string, string] => [`${names.get(id)}.java`, renderEnum(spec.enums![id]!, names.get(id)!, packageName)]),
    ['ModelEnum.java', renderModelEnum(packageName)],
    ...(boundNames.length > 0 ? [['ModelEnumBinding.java', renderBinding(packageName, boundNames)] as [string, string]] : []),
    ...(isNarrowed ? [['AllowedValues.java', renderAllowedValues(packageName)] as [string, string]] : []),
  ];
}
