import { camelCase, pascalCase } from "@genara-io/genarajs";
import type { PathSegment, ResolvedDataType, ResolvedEndpoint } from "@genara-io/plugin-sdk";
import { TYPESCRIPT } from "@genara-io/plugin-sdk/declaration";
import { Method, type DataType, type ProjectSpecificationAPI } from "@genara-io/model";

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

export const methodMap: Record<Method, string> = {
  [Method.GET]: "Get",
  [Method.POST]: "Post",
  [Method.PUT]: "Put",
  [Method.PATCH]: "Patch",
  [Method.DELETE]: "Delete",
  [Method.OPTIONS]: "Options",
  [Method.HEAD]: "Head",
};

/**
 * One method name per endpoint: camelCase, `handle` before a leading digit, a counter on a repeat
 * or on a name the class already has, such as the injected service property.
 */
export const buildHandlerNames = <E extends { name: string }>(eps: E[], reserved: readonly string[] = []): Map<E, string> => {
  const taken = new Set<string>(reserved);
  return new Map(eps.map((ep) => [ep, TYPESCRIPT.uniqueName(TYPESCRIPT.methodName(ep.name, "handle"), taken)]));
};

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

/**
 * The parameters of the method of an endpoint, in their order: a text per :name of the path, then its data types.
 * `source` is the name in the path, or `name` again; `slot` says where a data type stands in the request.
 */
export const listParameters = (ep: ResolvedEndpoint): { name: string; source: string; slot?: (typeof PARAMETERS)[number][0]; type?: ResolvedDataType }[] => {
  const taken = new Set<string>(PARAMETERS.map(([, , name]) => name));
  return [
    ...listPathNames(ep).map((source) => ({ name: TYPESCRIPT.uniqueName(TYPESCRIPT.parameterName(source, "param"), taken), source })),
    ...PARAMETERS.flatMap(([slot, , name]) => (ep.inputs[slot] === undefined ? [] : [{ name, source: name, slot, type: ep.inputs[slot] }])),
  ];
};
