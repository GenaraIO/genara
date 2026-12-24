import { camelCase, kebabCase, pascalCase } from "@genara-io/genarajs";
import { genara, genaraFor, userCode } from "@genara-io/genarajs";
import { resolveServiceEndpoints, type PathSegment, type ResolvedDataType, type ResolvedEndpoint } from "@genara-io/plugin-sdk";
import { TYPESCRIPT } from "@genara-io/plugin-sdk/declaration";
import {
  createTypeScriptWriter,
  formatTypeScriptSpecifier,
  type TypeScriptWriter,
} from "@genara-io/plugin-sdk/writer";
import {
  Method,
  type DataType,
  type ProjectSpecificationAPI,
  type Service,
} from "@genara-io/model";

import { declarationFor } from "./declaration";
import type { PluginInput } from "./plugin-input";

/** What the controller reads of a data type; a spec `DataType` and a resolved one both fit. */
type TypeRef = Pick<DataType, "id" | "name" | "isPredefined">;

export const usesSchema = (dt: TypeRef, plugins: PluginInput): boolean =>
  declarationFor(dt.id, plugins).validation === "schema";

/**
 * The literal text around the type name in the schema symbol. Split rather than substituted,
 * because the name itself has to stay a genara value — otherwise the rendered file loses
 * its anchor and a later rename cannot be tracked.
 */
const schemaAffixes = (dt: TypeRef, plugins: PluginInput): [string, string] => {
  const expression =
    declarationFor(dt.id, plugins).schemaExpression ?? "{typeName}Schema";
  const [prefix = "", suffix = ""] = expression.split("{typeName}");
  return [prefix, suffix];
};

/** The names a DTO import binds: the class or type, and the schema constant for a schema-validated one. */
export const buildDtoNames = (dt: TypeRef, plugins: PluginInput): string[] => {
  const name = pascalCase(dt.name)().toString();
  if (!usesSchema(dt, plugins)) return [name];
  const [prefix, suffix] = schemaAffixes(dt, plugins);
  return [name, `${prefix}${camelCase(dt.name)().toString()}${suffix}`];
};

export const importDto = (dt: TypeRef, plugins: PluginInput) => {
  // No runtime class to import: a value import of it in a decorated signature fails TS1272.
  if (declarationFor(dt.id, plugins).validation === "none") {
    return genara`// ${pascalCase(dt.name)} has no class, so no pipe validates it at runtime.
import type { ${pascalCase(dt.name)} } from './dto/${kebabCase(dt.name)}.dto';`;
  }
  if (!usesSchema(dt, plugins)) {
    return genara`import { ${pascalCase(dt.name)} } from './dto/${kebabCase(dt.name)}.dto';`;
  }

  const [prefix, suffix] = schemaAffixes(dt, plugins);
  // The type is inferred from the schema and has no runtime value: a plain import of it fails TS1272.
  return genara`import { type ${pascalCase(dt.name)}, ${prefix}${camelCase(dt.name)}${suffix} } from './dto/${kebabCase(dt.name)}.dto';`;
};

export const methodMap: Record<Method, string> = {
  [Method.GET]: "Get",
  [Method.POST]: "Post",
  [Method.PUT]: "Put",
  [Method.PATCH]: "Patch",
  [Method.DELETE]: "Delete",
  [Method.OPTIONS]: "Options",
  [Method.HEAD]: "Head",
};

// The global ValidationPipe only understands class-validator classes, so a schema-based DTO
// gets its schema handed to a pipe right at the parameter — otherwise it would not validate.
const param = (
  file: TypeScriptWriter,
  imported: string,
  name: string,
  dt: TypeRef,
  plugins: PluginInput,
) => {
  const decorator = file.use("@nestjs/common", imported);
  const scalar = scalarOf(dt);
  if (scalar !== undefined) return genara`@${decorator}() ${name}: ${scalar.annotation}`;
  if (!usesSchema(dt, plugins)) {
    return genara`@${decorator}() ${name}: ${pascalCase(dt.name)}`;
  }

  const [prefix, suffix] = schemaAffixes(dt, plugins);
  const pipe = file.use("./pipes/schema-validation.pipe", "SchemaValidationPipe");
  return genara`@${decorator}(new ${pipe}(${prefix}${camelCase(dt.name)}${suffix})) ${name}: ${pascalCase(dt.name)}`;
};

/**
 * One method name per endpoint: camelCase, `handle` before a leading digit, a counter on a repeat
 * or on a name the class already has, such as the injected service property.
 */
export const buildHandlerNames = <E extends { name: string }>(eps: E[], reserved: readonly string[] = []): Map<E, string> => {
  const taken = new Set<string>(reserved);
  return new Map(eps.map((ep) => [ep, TYPESCRIPT.uniqueName(TYPESCRIPT.methodName(ep.name, "handle"), taken)]));
};

// Predefined types are TypeScript's own: a parameter is typed `string`.
const SCALARS: Record<string, { annotation: string }> = {
  STRING: { annotation: "string" },
  NUMBER: { annotation: "number" },
  INTEGER: { annotation: "number" },
  BOOLEAN: { annotation: "boolean" },
  DATE: { annotation: "Date" },
};

const scalarOf = (dt: TypeRef) => (dt.isPredefined ? SCALARS[dt.name.toUpperCase()] : undefined);

/** The spec path in Nest's syntax: `/invoices/:id`. */
export const buildRoutePath = (path: PathSegment[]): string =>
  `/${path.map((segment) => ("text" in segment ? segment.text : `:${segment.param}`)).join("/")}`;

// Header, path, form or body (form wins), then query: the order the handler signature has always had.
export const PARAMETERS = [
  ["headers", "Headers", "headers"],
  ["path", "Param", "params"],
  ["form", "Body", "formdata"],
  ["body", "Body", "body"],
  ["query", "Query", "query"],
] as const;

// Nest answers 201 to a POST and 200 to everything else; any other first success status is written out.
// Read off the spec: the resolved endpoint leaves out an answer without a data type, such as 204.
export const httpCodeOf = (project: Pick<ProjectSpecificationAPI["project"], "endpointResponseDataTypeAssociations">, ep: ResolvedEndpoint): number | undefined => {
  const statuses = Object.values(project.endpointResponseDataTypeAssociations ?? {})
    .filter((response) => response.endpointId === ep.id && response.httpStatusCode >= 200 && response.httpStatusCode < 300)
    .map((response) => response.httpStatusCode);
  const status = statuses.length > 0 ? Math.min(...statuses) : undefined;
  return status === (ep.method === Method.POST ? 201 : 200) ? undefined : status;
};

/** The names in the path that are parameters of their own: every :name, unless the path has a data type. */
export const listPathNames = (ep: ResolvedEndpoint): string[] =>
  ep.inputs.path === undefined ? ep.path.flatMap((segment) => ("param" in segment ? [segment.param] : [])) : [];

export const endpoint = (
  ep: ResolvedEndpoint,
  plugins: PluginInput,
  handlerName: string = camelCase(ep.name)().toString(),
  file: TypeScriptWriter = createTypeScriptWriter(),
  status?: number,
) => {
  const method = file.use("@nestjs/common", methodMap[ep.method as Method]);
  const params = PARAMETERS.flatMap(([slot, decorator, name]) => {
    const dt: ResolvedDataType | undefined = ep.inputs[slot];
    return dt === undefined ? [] : [param(file, decorator, name, dt, plugins)];
  });

  const named = listPathNames(ep);
  if (named.length > 0) {
    const decorator = file.use("@nestjs/common", "Param");
    const taken = new Set<string>(PARAMETERS.map(([, , name]) => name));
    params.unshift(...named.map((name) => genara`@${decorator}(${JSON.stringify(name)}) ${TYPESCRIPT.uniqueName(TYPESCRIPT.methodName(name, "param"), taken)}: string`));
  }

  // One genara line per decorator: a newline inside an interpolated string picks up the column it sits at.
  const decorators = [
    `@${method}(${JSON.stringify(buildRoutePath(ep.path))})`,
    ...(status === undefined ? [] : [`@${file.use("@nestjs/common", "HttpCode")}(${status})`]),
  ].map((line) => genara`${line}`);
  return genara`
  ${genaraFor(decorators, (line) => line, "\n")}
  ${handlerName}(${genaraFor(params, (p) => p, ",")}){
   ${userCode("//Your code comes here")}
  }
  `;
};

export const projectController = (
  api: ProjectSpecificationAPI,
  thisService: Service,
  plugins: PluginInput = {},
) => {
  const dtos: Record<string, ResolvedDataType> = {};
  const eps = resolveServiceEndpoints(api.project, thisService.id!);
  // Only what a parameter names: a response type is imported by genara/swagger, which writes @ApiResponse.
  for (const { inputs } of eps) {
    for (const dt of [inputs.query, inputs.path, inputs.body, inputs.headers, inputs.form]) {
      if (dt !== undefined && !dt.isPredefined) dtos[dt.id] = dt;
    }
  }

  // The writer records each import where the code uses it; the endpoints render first so it has them all.
  // The DTO names are declared first: a `Query` DTO keeps its name, Nest's `Query` gives way as `Query2`.
  const file = createTypeScriptWriter().declare(...Object.values(dtos).flatMap((dt) => buildDtoNames(dt, plugins)));
  const controller = file.use("@nestjs/common", "Controller");
  const handlerNames = buildHandlerNames(eps, [camelCase(thisService.name)().toString()]);
  const endpoints = eps.map((ep) => endpoint(ep, plugins, handlerNames.get(ep), file, httpCodeOf(api.project, ep)));
  const pickSpecifiers = (module: string) => file.listImports(module).map(formatTypeScriptSpecifier).sort();
  // One string at column 0: a newline inside an interpolated string picks up the column it sits at.
  const packageImports = `import {\n${pickSpecifiers("@nestjs/common").map((d) => `  ${d},`).join("\n")}\n} from '@nestjs/common';`;
  const pipe = pickSpecifiers("./pipes/schema-validation.pipe");
  const pipeImport = pipe.length > 0 ? `import { ${pipe.join(", ")} } from './pipes/schema-validation.pipe';\n` : "";

  return genara`${packageImports}

${pipeImport}${genaraFor(Object.values(dtos), (v) => importDto(v, plugins), "\n")}

import  { ${pascalCase(thisService.name)}Service } from './${kebabCase(thisService.name)}.service';
@${controller}()
export class ${pascalCase(thisService.name)}Controller {
  constructor(private readonly ${camelCase(thisService.name)}:  ${pascalCase(thisService.name)}Service) {}

  ${genaraFor(endpoints, (v) => v, "\n")}

}

`;
};
