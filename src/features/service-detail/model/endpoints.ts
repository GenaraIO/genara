import type { EndpointResponse } from "@/features/endpoint";

export type EndpointRow = {
  endpoint: EndpointResponse;
  group: string;
  request: string;
  response: string;
  io: string;
  described: boolean;
};

export type EndpointGroup = { name: string; rows: EndpointRow[] };

type TypeRef = { id: string; isArray: boolean; name?: string };

const isSuccess = (status: number) => status >= 200 && status < 300;

export const endpointGroup = (path: string): string => {
  const segment = path.split("/").find((part) => part && !part.startsWith(":") && !part.startsWith("{"));
  return segment ? `/${segment}` : "/";
};

function responseRef(endpoint: EndpointResponse): TypeRef | null {
  const responses = endpoint.responseDataTypes ?? [];
  const chosen = responses.find((entry) => isSuccess(entry.httpStatusCode)) ?? responses[0];
  if (chosen) {
    if (!chosen.dataTypeId) return null;
    return { id: chosen.dataTypeId, isArray: Boolean(chosen.isArray), ...(chosen.isPredefinedDataType ? { name: chosen.dataTypeId } : {}) };
  }

  const bodyId = endpoint.responseBody?.dataTypeId;
  return bodyId ? { id: bodyId, isArray: false } : null;
}

export const endpointTypeIds = (endpoint: EndpointResponse): string[] =>
  [
    endpoint.responseBody?.dataTypeId,
    ...(endpoint.responseDataTypes ?? []).filter((entry) => !entry.isPredefinedDataType).map((entry) => entry.dataTypeId),
    endpoint.queryParamDatatypeId,
    endpoint.pathParamDatatypeId,
    endpoint.bodyDatatypeId,
    endpoint.headerDatatypeId,
    endpoint.formDatatypeId,
  ].filter((id): id is string => Boolean(id));

function toEndpointRow(endpoint: EndpointResponse, typeNames: Map<string, string>): EndpointRow {
  const nameOf = (id: string | null | undefined) => (id ? (typeNames.get(id) ?? "—") : "—");

  const request = nameOf(endpoint.bodyDatatypeId);
  const ref = responseRef(endpoint);
  const response = ref ? `${ref.name ?? nameOf(ref.id)}${ref.isArray ? "[]" : ""}` : "—";

  return {
    endpoint,
    group: endpointGroup(endpoint.path),
    request,
    response,
    io: request === "—" ? response : `${request} → ${response}`,
    described: Boolean(endpoint.description?.trim()),
  };
}

export const endpointRows = (endpoints: EndpointResponse[], typeNames: Map<string, string>): EndpointRow[] =>
  endpoints.map((endpoint) => toEndpointRow(endpoint, typeNames));

export function groupEndpoints(rows: EndpointRow[]): EndpointGroup[] {
  const groups = new Map<string, EndpointRow[]>();
  for (const row of rows) {
    groups.set(row.group, [...(groups.get(row.group) ?? []), row]);
  }
  return [...groups].map(([name, grouped]) => ({ name, rows: grouped }));
}

export function matchesEndpoint(row: EndpointRow, query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;

  const haystack = [row.endpoint.path, row.endpoint.name, row.endpoint.description ?? "", row.request, row.response];
  return haystack.join(" ").toLowerCase().includes(needle);
}
