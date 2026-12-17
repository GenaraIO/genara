import { camelCase, kebabCase, pascalCase, genara, genaraFor } from "@knochengesichters1/genarajs";
import {
  type DataType,
  type Field,
  type ProjectSpecificationAPI,
} from "@genara-io/model";
import {
  buildVocabulary,
  resolveType,
  targetFor,
  TYPESCRIPT,
  type DataTypeDefinition,
  CLASS_VALIDATOR_CONSTRAINTS,
  mergeSelectorTables,
} from "./vocabulary";
import {
  declarationFor,
  declarationImports,
  declarationSegments,
  renderDeclaration,
  type DeclarationField,
  type ModelDeclarationSpec,
} from "./declaration";
import type { PluginInput } from "./plugin-input";
import {
  buildConstraintMappings,
  CONSTRAINT_NAMES,
  CONSTRAINTS,
  resolveConstraints,
  resolveConstraintTarget,
  resolveRenderedTypeId,
  type ConstraintMappings,
  type FieldConstraints,
  type ResolvedConstraints,
} from "@genara-io/plugin-sdk/declaration";

// Matches one backslash or single quote; each match gets a backslash in front.
const quoteString = (value: string): string => `'${value.replace(/[\\']/g, "\\$&")}'`;

// The values a field allows: its enum's members, narrowed by enumValues.
function findAllowedValues(api: ProjectSpecificationAPI, field: Field): (string | number)[] | undefined {
  const members = field.enumId === undefined ? undefined : api.project.enums?.[field.enumId]?.members;
  if (!members) return undefined;
  const values = members.map((member) => member.value);
  return field.enumValues === undefined ? values : values.filter((value) => field.enumValues!.includes(value));
}

const buildLiteral = (value: string | number): string => (typeof value === "string" ? quoteString(value) : String(value));

// Schema styles replace the item type; class-validator adds IsIn. Styles without validation keep the plain type.
function buildEnumCheck(allowed: (string | number)[] | undefined, spec: ModelDeclarationSpec, isArray: boolean): ResolvedConstraints | undefined {
  if (!allowed) return undefined;
  const list = `[${allowed.map(buildLiteral).join(", ")}]`;
  const base = { itemChecks: [], listChecks: [], annotations: [], imports: [], skipped: [] };
  if (spec.annotationImport === "class-validator") {
    return { ...base, annotations: [{ name: "IsIn", argument: isArray ? `${list}, { each: true }` : list }] };
  }
  // Schema builders reject an empty list at the type level, so an empty subset keeps the plain type.
  if (allowed.length === 0) return undefined;
  if (spec.strategy === "valibot") return { ...base, itemType: `v.picklist(${list})` };
  if (spec.strategy !== "zod") return undefined;
  if (allowed.every((value) => typeof value === "string")) return { ...base, itemType: `z.enum(${list})` };
  const literals = allowed.map((value) => `z.literal(${buildLiteral(value)})`);
  return { ...base, itemType: literals.length === 1 ? literals[0] : `z.union([${literals.join(", ")}])` };
}

// An enum type replaces the item type, so every rendered per-value check is dropped and reported as skipped.
export function mergeEnumCheck(
  resolved: ResolvedConstraints | undefined,
  check: ResolvedConstraints | undefined,
  isArray: boolean,
  stored: FieldConstraints | undefined,
): ResolvedConstraints | undefined {
  if (!check) return resolved;
  const own = resolved ?? { itemChecks: [], listChecks: [], annotations: [], imports: [], skipped: [] };
  if (!check.itemType) return { ...own, annotations: [...own.annotations, ...check.annotations] };
  // Stored, not yet skipped, and per value (an array's own checks, e.g. minItems, stay).
  const dropped = CONSTRAINT_NAMES.filter(
    (name) =>
      stored?.[name] !== undefined &&
      stored[name] !== false &&
      !own.skipped.some((entry) => entry.name === name) &&
      !(isArray && CONSTRAINTS[name].target === "array"),
  );
  return {
    ...own,
    itemType: check.itemType,
    itemChecks: [],
    ...(isArray ? {} : { listChecks: [] }),
    annotations: [...own.annotations, ...check.annotations],
    skipped: [...own.skipped, ...dropped.map((name) => ({ name, reason: "inapplicable" as const }))],
  };
}

const buildTypeName = (name: string): string => TYPESCRIPT.typeName(pascalCase(name)().toString());

function declarationFields(
  api: ProjectSpecificationAPI,
  parentId: string,
  fields: Field[],
  vocabulary: Map<string, DataTypeDefinition>,
  spec: ModelDeclarationSpec,
  plugins: PluginInput,
): DeclarationField[] {
  const target = spec.strategy ? targetFor(spec.strategy) : targetFor();
  const constraintMappings: ConstraintMappings = buildConstraintMappings(TYPESCRIPT.constraintMappings, [
    mergeSelectorTables(CLASS_VALIDATOR_CONSTRAINTS, plugins.constraintMappings ?? {}),
  ]);

  return fields.map((field) => {
    const dataType = api.dataTypeProvider.get(field.dataTypeId);
    const isArray = field.isArray ?? false;
    // A DATE with format date renders as an ISO date string, the STRING mappings check it.
    const typeId = dataType.isPredefined ? resolveRenderedTypeId(vocabulary, dataType.name, field.constraints) : dataType.name;
    // A constraint the style cannot render is left out here; the editor shows it as skipped.
    const resolvedConstraints = resolveConstraints({
      constraints: field.constraints,
      mappings: constraintMappings,
      target,
      valueTarget: dataType.isPredefined ? resolveConstraintTarget(vocabulary, typeId) : undefined,
      isArray,
      literals: TYPESCRIPT,
      acceptsChecks: spec.constraintTemplate !== undefined,
    });
    const constraints = mergeEnumCheck(resolvedConstraints, buildEnumCheck(findAllowedValues(api, field), spec, isArray), isArray, field.constraints);
    const base = {
      name: field.name,
      isArray,
      isRequired: field.isRequired ?? false,
      ...(field.isNullable === true ? { isNullable: true } : {}),
      ...(constraints ? { constraints } : {}),
    };

    // A project-defined type is imported from its own DTO file; only an enum gets a validator of its own.
    if (!dataType.isPredefined) {
      const typeName = buildTypeName(dataType.name);
      const imports =
        dataType.id === parentId ? [] : [`import { ${typeName} } from './${kebabCase(dataType.name)().toString()}.dto';`];
      const isEnum = declarationFor(dataType.id, plugins).kind === "enum";
      return { ...base, resolved: { type: typeName, imports, annotations: [], ...(isEnum ? { isEnum } : {}) } };
    }

    return { ...base, resolved: resolveType(vocabulary, typeId, target) };
  });
}

export const requestDTO = (
  api: ProjectSpecificationAPI,
  datatype: DataType,
  declaration: ModelDeclarationSpec,
  plugins: PluginInput = {},
) => {
  const vocabulary = buildVocabulary(plugins.dataTypes, plugins.typeMappings);
  const fields: Field[] = Object.values(api.fieldProvider.findByDataTypeId(datatype.id!));
  const declared = declarationFields(api, datatype.id!, fields, vocabulary, declaration, plugins);

  const imports = declarationImports(declaration, declared);
  const segments = declarationSegments(renderDeclaration(declaration, declared));

  // Each name placeholder stays a genara value, so the rendered file keeps its anchor groups.
  const body = genaraFor(
    segments,
    (segment) => {
      if ("text" in segment) return genara`${segment.text}`;
      // Through the profile, like the preview: a name that clashes with a keyword is escaped
      // the same way on both sides.
      // `()` + toString(): the case helpers return a ComponentResultBuilder, and typeName
      // takes the finished string -- the same call genarajs uses in its own tests.
      return segment.placeholder === "TypeName"
        ? genara`${TYPESCRIPT.typeName(pascalCase(datatype.name)().toString())}`
        : genara`${TYPESCRIPT.typeName(camelCase(datatype.name)().toString())}`;
    },
    "",
  );

  // A file without imports, such as an enum, starts with its declaration.
  if (imports.length === 0) return genara`
${body}
`;

  return genara`
${imports.join("\n")}


${body}
`;
};
