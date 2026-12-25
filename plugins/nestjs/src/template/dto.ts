import { camelCase, kebabCase, pascalCase, genara, genaraFor } from "@genara-io/genarajs";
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
  type ResolvedType,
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

// A query, a path, headers and a form reach the server as text; a body has the types of JSON.
const TEXT_INPUTS = ["queryParamDatatypeId", "pathParamDatatypeId", "headerDatatypeId", "formDatatypeId"] as const;

type InputUse = { asText: boolean; asJson: boolean };

/** How the endpoints of the project take a data type: as text, as JSON, or both. */
function readInputUse(api: ProjectSpecificationAPI, dataTypeId: string): InputUse {
  const endpoints = Object.values(api.project.endpoints ?? {});
  return {
    asText: endpoints.some((endpoint) => TEXT_INPUTS.some((key) => endpoint[key] === dataTypeId)),
    asJson: endpoints.some((endpoint) => endpoint.bodyDatatypeId === dataTypeId),
  };
}

const INPUTS = [...TEXT_INPUTS, "bodyDatatypeId"] as const;

/** Whether a request brings this data type, itself or inside another one. */
function isInput(api: ProjectSpecificationAPI, dataTypeId: string): boolean {
  const open = Object.values(api.project.endpoints ?? {}).flatMap((endpoint) => INPUTS.map((key) => endpoint[key]));
  const seen = new Set<string>();
  while (open.length > 0) {
    const id = open.pop();
    if (!id || seen.has(id)) continue;
    if (id === dataTypeId) return true;
    seen.add(id);
    for (const field of Object.values(api.fieldProvider.findByDataTypeId(id)) as Field[]) open.push(field.dataTypeId);
  }
  return false;
}

// IsInt lets 1e19 pass, which no longer is the number that was sent and which a database client refuses; z.int() stops here too.
const SAFE_BOUNDS: FieldConstraints = { minimum: Number.MIN_SAFE_INTEGER, maximum: Number.MAX_SAFE_INTEGER };

const NUMBERS = new Set(["INTEGER", "NUMBER", "DOUBLE"]);

/** `?limit=3` arrives as "3": a number or a boolean of a text input is read from it before the checks run. */
function readFromText(resolved: ResolvedType, typeId: string, spec: ModelDeclarationSpec, use: InputUse): ResolvedType {
  const isNumber = NUMBERS.has(typeId);
  if (!use.asText || (!isNumber && typeId !== "BOOLEAN")) return resolved;
  if (spec.annotationImport === "class-validator") {
    const annotation = isNumber
      ? { name: "Type", argument: "() => Number" }
      : { name: "Transform", argument: "({ value }) => (value === 'true' ? true : value === 'false' ? false : value)" };
    return {
      ...resolved,
      externalAnnotations: [...(resolved.externalAnnotations ?? []), annotation],
      imports: [...resolved.imports, `import { ${annotation.name} } from 'class-transformer';`],
    };
  }
  // A schema that reads text refuses a JSON boolean, so a type a body has as well keeps the one for JSON.
  if (use.asJson) return resolved;
  const replacements: Record<string, [string, string]> = isNumber
    ? { zod: ["z.number()", "z.coerce.number()"], valibot: ["v.number()", "v.pipe(v.string(), v.transform(Number), v.number())"] }
    : { zod: ["z.boolean()", "z.stringbool()"], valibot: ["v.boolean()", "v.pipe(v.picklist(['true', 'false']), v.transform((value) => value === 'true'))"] };
  const replacement = replacements[spec.strategy ?? ""];
  return replacement ? { ...resolved, type: resolved.type.replace(...replacement) } : resolved;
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

  const use = readInputUse(api, parentId);
  const needsBounds = spec.annotationImport === "class-validator" && isInput(api, parentId);
  return fields.map((field) => {
    const dataType = api.dataTypeProvider.get(field.dataTypeId);
    const isArray = field.isArray ?? false;
    // A DATE with format date renders as an ISO date string, the STRING mappings check it.
    const typeId = dataType.isPredefined ? resolveRenderedTypeId(vocabulary, dataType.name, field.constraints) : dataType.name;
    // A constraint the style cannot render is left out here; the editor shows it as skipped.
    const isBounded = needsBounds && dataType.isPredefined && typeId === "INTEGER" && field.enumId === undefined;
    const resolvedConstraints = resolveConstraints({
      constraints: isBounded ? { ...SAFE_BOUNDS, ...field.constraints } : field.constraints,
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

    return { ...base, resolved: readFromText(resolveType(vocabulary, typeId, target), typeId, spec, use) };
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
