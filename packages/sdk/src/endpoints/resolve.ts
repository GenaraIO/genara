/** Structural, so `ProjectSpecification` (`ctx.specData`, `api.project`) and a plugin's narrowed spec both fit. */
export type EndpointSource = {
  dataTypes?: Readonly<Record<string, SourceDataType>>;
  fields?: Readonly<Record<string, SourceField>>;
  endpoints?: Readonly<Record<string, SourceEndpoint>>;
  endpointResponseDataTypeAssociations?: Readonly<Record<string, SourceResponse>>;
};

export type SourceDataType = { name: string; isPredefined?: boolean };

export type SourceField = {
  name: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isRequired: boolean;
  isArray?: boolean;
};

export type SourceEndpoint = {
  name: string;
  method: string;
  path: string;
  serviceId: string;
  description?: string;
  pathParamDatatypeId?: string;
  queryParamDatatypeId?: string;
  headerDatatypeId?: string;
  formDatatypeId?: string;
  bodyDatatypeId?: string;
};

export type SourceResponse = {
  endpointId: string;
  // Absent: the response answers without a body (spec 12.1.0).
  dataTypeId?: string;
  httpStatusCode?: number;
  isArray?: boolean;
};

export type ResolvedField = {
  id: string;
  name: string;
  dataTypeId: string;
  isRequired: boolean;
  isArray: boolean;
};

/** A data type with its own fields in spec order; a predefined one (`STRING`, …) has none. */
export type ResolvedDataType = {
  id: string;
  name: string;
  isPredefined: boolean;
  fields: ResolvedField[];
};

/** One path segment as the spec spells it: literal text, or a parameter name without its `:`. */
export type PathSegment = { text: string } | { param: string };

/** Where a request carries data. `body` is absent whenever `form` is set: form wins. */
export type ResolvedInputs = {
  path?: ResolvedDataType;
  query?: ResolvedDataType;
  headers?: ResolvedDataType;
  form?: ResolvedDataType;
  body?: ResolvedDataType;
};

export type ResolvedResponse = { status: number; dataType: ResolvedDataType; isArray: boolean };

/** Language-neutral: framework syntax (`:id`, `{id}`, decorators) and naming stay with the plugin. */
export type ResolvedEndpoint = {
  id: string;
  serviceId: string;
  name: string;
  /** Upper case as in the spec: `GET`, `POST`, … */
  method: string;
  description?: string;
  /** Empty segments are dropped, so `/invoices/:id/` and `/invoices/:id` resolve alike. */
  path: PathSegment[];
  inputs: ResolvedInputs;
  /** The lowest 2xx response. */
  success?: ResolvedResponse;
  /** Every response but `success`, by status: errors, but also 1xx, 3xx and further 2xx. */
  others: ResolvedResponse[];
};

const SLOTS = [
  ['path', 'pathParamDatatypeId'],
  ['query', 'queryParamDatatypeId'],
  ['headers', 'headerDatatypeId'],
  ['form', 'formDatatypeId'],
  ['body', 'bodyDatatypeId'],
] as const;

const DEFAULT_STATUS = 200;

const isSuccess = (status: number): boolean => status >= 200 && status <= 299;

// RFC 9110 §15: a status code is a three-digit integer from 100 to 599.
const isStatusCode = (status: number): boolean => Number.isInteger(status) && status >= 100 && status <= 599;

/** A data type by id with its fields, or undefined when the id is unset or points nowhere. */
export function resolveDataType(spec: EndpointSource, dataTypeId: string | undefined): ResolvedDataType | undefined {
  const dataType = dataTypeId === undefined ? undefined : spec.dataTypes?.[dataTypeId];
  if (dataTypeId === undefined || dataType === undefined) return undefined;

  const fields = Object.entries(spec.fields ?? {})
    .filter(([, field]) => field.parentDataTypeId === dataTypeId)
    .map(([id, field]) => ({
      id,
      name: field.name,
      dataTypeId: field.dataTypeId,
      isRequired: field.isRequired,
      isArray: field.isArray === true,
    }));
  return { id: dataTypeId, name: dataType.name, isPredefined: dataType.isPredefined === true, fields };
}

/** `/invoices/:id` -> `[{ text: 'invoices' }, { param: 'id' }]`. */
export function buildPathSegments(path: string): PathSegment[] {
  return path
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => (segment.startsWith(':') ? { param: segment.slice(1) } : { text: segment }));
}

function buildInputs(spec: EndpointSource, endpoint: SourceEndpoint): ResolvedInputs {
  const inputs: ResolvedInputs = {};
  for (const [slot, key] of SLOTS) {
    const dataType = resolveDataType(spec, endpoint[key]);
    if (dataType !== undefined) inputs[slot] = dataType;
  }
  // Decided 2026-11-20: a request cannot be form data and JSON at once, so the form wins.
  if (inputs.form !== undefined) delete inputs.body;
  return inputs;
}

/**
 * Every response of one endpoint, one per status (the first in spec order wins), by status. A
 * status outside 100–599 or not an integer throws: no framework can declare it.
 */
export function findEndpointResponses(spec: EndpointSource, endpointId: string): ResolvedResponse[] {
  const byStatus = new Map<number, ResolvedResponse>();
  for (const [id, association] of Object.entries(spec.endpointResponseDataTypeAssociations ?? {})) {
    if (association.endpointId !== endpointId) continue;
    const status = association.httpStatusCode ?? DEFAULT_STATUS;
    if (!isStatusCode(status)) throw new Error(`Response "${id}" of endpoint "${endpointId}" has the status ${status}; a status is an integer from 100 to 599.`);
    const dataType = resolveDataType(spec, association.dataTypeId);
    if (dataType === undefined || byStatus.has(status)) continue;
    byStatus.set(status, { status, dataType, isArray: association.isArray === true });
  }
  return [...byStatus.values()].sort((left, right) => left.status - right.status);
}

/** One endpoint of the spec, resolved; undefined for an unknown id. */
export function resolveEndpoint(spec: EndpointSource, endpointId: string): ResolvedEndpoint | undefined {
  const endpoint = spec.endpoints?.[endpointId];
  if (endpoint === undefined) return undefined;

  const responses = findEndpointResponses(spec, endpointId);
  const success = responses.find((response) => isSuccess(response.status));
  return {
    id: endpointId,
    serviceId: endpoint.serviceId,
    name: endpoint.name,
    method: endpoint.method,
    ...(endpoint.description === undefined ? {} : { description: endpoint.description }),
    path: buildPathSegments(endpoint.path),
    inputs: buildInputs(spec, endpoint),
    ...(success === undefined ? {} : { success }),
    others: responses.filter((response) => response !== success),
  };
}

/** The endpoints of one service, resolved, in spec order. */
export function resolveServiceEndpoints(spec: EndpointSource, serviceId: string): ResolvedEndpoint[] {
  return Object.entries(spec.endpoints ?? {})
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id]) => resolveEndpoint(spec, id) as ResolvedEndpoint);
}
