// status decides how guard() renders it: 401/403 → `refused:`, everything else → `rejected:`.
export class GenaraApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = 'GenaraApiError';
    this.status = status;
  }
}

type FieldDetail = { field?: unknown; code?: unknown; params?: unknown };

// How an agent fixes a code; appended to the reason, the codes themselves stay as clients match them.
export const ERROR_REMEDIES: Readonly<Record<string, string>> = {
  ERR_ENDPOINT_PARAM_LOCATION_NOT_ALLOWED:
    'Only POST, PUT and PATCH take bodyDatatypeId or formDatatypeId; for GET, DELETE, HEAD or OPTIONS leave both empty, put an id in the path as /:id typed by pathParamDatatypeId, filters in queryParamDatatypeId.',
  ERR_ENDPOINT_PATH_REQUIRED: 'Send a path relative to the service baseUrl, such as /users or /users/:id; "/" alone is the service root.',
  ERR_ENDPOINT_PATH_MISSING_LEADING_SLASH: 'Start the path with "/", such as /users/:id; "/" alone is the service root.',
  ERR_ENDPOINT_PATH_TOO_LONG: 'Shorten the path to at most 300 characters.',
  ERR_CLIENT_ENDPOINT_PATH_TOO_LONG: 'Shorten the path to at most 300 characters.',
  ERR_ENDPOINT_NAME_REQUIRED: 'Send a non-empty endpoint name, such as "Get user".',
  ERR_ENDPOINT_NAME_TOO_LONG: 'Shorten the endpoint name to at most 100 characters.',
  ERR_ENDPOINT_METHOD_INVALID: 'Use one of GET, POST, PUT, PATCH, DELETE, HEAD or OPTIONS, in upper case.',
  ERR_ENDPOINT_RESPONSE_STATUS_DUPLICATE: 'List each httpStatusCode once in responseDataTypes; for several shapes under one status, make one data type that covers them.',
  ERR_ENDPOINT_IN_USE: 'check_references names what still holds the endpoint; clear its responseDataTypes with update_endpoint and remove the other references first, then delete again.',
  ERR_ENDPOINT_NOT_FOUND: 'Take the endpoint id from list_endpoints of the same serviceId; an id from another service or project does not match.',
  ERR_PLUGIN_CONFIG_INVALID:
    'Use only the option keys and rule ids the plugin declares (list_catalog_plugins shows them), with values of their kind: config is {"options": {...}, "rules": {"<rule id>": "off" | "warn" | "error"}}.',
  ERR_FIELD_TYPE_UNKNOWN: 'Give each field a type from list_field_types or the name or id of a data type of this project; create a missing data type first.',
};

const collectRemedies = (codes: unknown[]): string[] => [
  ...new Set(codes.flatMap((code) => (typeof code === 'string' && ERROR_REMEDIES[code] ? [ERROR_REMEDIES[code]] : []))),
];

const withRemedies = (parts: string[], codes: unknown[]): string =>
  [...parts, ...collectRemedies(codes).map((remedy) => `fix: ${remedy}`)].join(' — ');

const withParams = (code: string, params: unknown): string =>
  params && typeof params === 'object' && Object.keys(params).length > 0
    ? `${code} ${JSON.stringify(params)}`
    : code;

// The reason a failing body gives: a `message`, or the `code` and `details` of problem details.
export function describeFailure(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const { message, code, params, details } = body as {
    message?: unknown;
    code?: unknown;
    params?: unknown;
    details?: unknown;
  };
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.map(String).join('; ');
  const named = (Array.isArray(details) ? (details as FieldDetail[]) : []).filter((detail) => typeof detail?.code === 'string');
  const fields = named.map((detail) => `${String(detail.field ?? '?')}: ${withParams(String(detail.code), detail.params)}`);
  const codes = [code, ...named.map((detail) => detail.code)];
  // A conflict carries its reason only in details, without a top-level code.
  if (typeof code !== 'string') return fields.length > 0 ? withRemedies(fields, codes) : undefined;
  return withRemedies([withParams(code, params), ...fields], codes);
}
