import { STATUS_CODES } from 'node:http';
import { collectProtectedEndpoints, type EndpointSource, type PluginContext, type ResolvedDataType, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import {
  buildGoExportedName,
  type ConstraintName,
  type FieldConstraints,
  filterApplicableConstraints,
  findPatternProblem,
  GO_VOCABULARY,
  resolveConstraintTarget,
  TIME_PATTERN,
  translatePattern,
} from '@genara-io/plugin-sdk/declaration';

type Schema = Record<string, unknown>;
type SpecField = {
  name: string;
  description?: string;
  parentDataTypeId: string;
  dataTypeId: string;
  isRequired: boolean;
  isNullable?: boolean;
  isArray?: boolean;
  constraints?: FieldConstraints;
  enumId?: string;
  enumValues?: (string | number)[];
};
type SpecEnum = { name: string; description?: string; kind: 'string' | 'number'; members: { value: string | number }[] };
type Spec = {
  services: Record<string, { name: string }>;
  dataTypes: Record<string, { name: string; description?: string; isPredefined?: boolean }>;
  fields: Record<string, SpecField>;
  enums?: Record<string, SpecEnum>;
  endpointResponseDataTypeAssociations?: Record<string, { endpointId: string; dataTypeId?: string; httpStatusCode?: number }>;
};

/** What the predefined types look like in JSON; a type that is not here may hold anything. */
const SCALARS: Record<string, Schema> = {
  STRING: { type: 'string' },
  NUMBER: { type: 'number' },
  BOOLEAN: { type: 'boolean' },
  DATE: { type: 'string', format: 'date-time' },
  BIGINT: { type: 'integer', format: 'int64' },
  INTEGER: { type: 'integer', format: 'int32' },
  DOUBLE: { type: 'number', format: 'double' },
};

const VOCABULARY = new Map(GO_VOCABULARY.map((type) => [type.id, type]));
const TEXT_CHECKS = new Set<ConstraintName>(['pattern', 'startsWith', 'endsWith', 'includes']);
const LIST_RULES = new Set<ConstraintName>(['minItems', 'maxItems', 'uniqueItems']);

// Every character with a meaning in a pattern, so a text is taken as it stands.
const PATTERN_SYNTAX = /[.*+?^${}()|[\]\\]/g;

/** A pattern, or the check that a text starts with, ends with or contains another one, as a pattern. */
function buildPattern(name: ConstraintName, text: string): string {
  const escaped = text.replace(PATTERN_SYNTAX, '\\$&');
  if (name === 'startsWith') return `^${escaped}`;
  if (name === 'endsWith') return `${escaped}$`;
  return name === 'includes' ? escaped : text;
}

/** The format of a text; a time of the model has no offset, which the format `time` of JSON Schema asks for. */
function buildFormat(format: string): Schema {
  if (format === 'time') return { pattern: TIME_PATTERN };
  return { format: format === 'url' ? 'uri' : format };
}

/** The rules of a field as keywords of JSON Schema: those of a single value, and those of the list around it. */
function buildRules(typeName: string, field: SpecField): { value: Schema; list: Schema } {
  const constraints = field.constraints ?? {};
  const value: Schema = {};
  const list: Schema = {};
  const patterns: string[] = [];
  for (const name of filterApplicableConstraints(resolveConstraintTarget(VOCABULARY, typeName), field.isArray === true)) {
    const rule = constraints[name];
    if (rule === undefined || rule === false) continue;
    if (LIST_RULES.has(name)) list[name] = rule;
    else if (name === 'format') Object.assign(value, buildFormat(rule as string));
    else if (TEXT_CHECKS.has(name)) {
      const pattern = buildPattern(name, rule as string);
      // The app checks no pattern that does not compile, so the document does not name it either.
      if (findPatternProblem(pattern) === undefined) patterns.push(translatePattern(pattern));
    } else value[name] = rule;
  }
  // A schema holds one pattern; further ones have to match as well.
  const [first, ...more] = [...(typeof value.pattern === 'string' ? [value.pattern] : []), ...patterns];
  if (first !== undefined) value.pattern = first;
  if (more.length > 0) value.allOf = more.map((pattern) => ({ pattern }));
  return { value, list };
}

// What the name of a component may not hold: anything but letters without accents, digits, dot, dash and underscore.
const COMPONENT_REFUSED = /[^A-Za-z0-9._-]/g;

/** Collects the schemas of the types and enums a document refers to, each under a name of its own. */
class Components {
  readonly schemas: Record<string, Schema> = {};
  private readonly names = new Map<string, string>();

  constructor(private readonly spec: Spec) {}

  /** The reference to a declared type or an enum; its schema is built with the first one. */
  private refer(id: string, name: string, build: () => Schema): Schema {
    let taken = this.names.get(id);
    if (taken === undefined) {
      const base = buildGoExportedName(name, 'Type').replace(COMPONENT_REFUSED, '_');
      taken = base;
      for (let suffix = 2; taken in this.schemas; suffix += 1) taken = `${base}${suffix}`;
      this.names.set(id, taken);
      // Holds the name while the fields are read, since a type may hold itself.
      this.schemas[taken] = {};
      this.schemas[taken] = build();
    }
    return { $ref: `#/components/schemas/${taken}` };
  }

  private buildEnum(enumId: string, field: SpecField): Schema {
    const { name, description, kind, members } = this.spec.enums![enumId]!;
    const type = kind === 'string' ? 'string' : members.every(({ value }) => Number.isInteger(value)) ? 'integer' : 'number';
    const values = members.map(({ value }) => value);
    const allowed = field.enumValues === undefined ? values : values.filter((value) => field.enumValues!.includes(value));
    if (allowed.length < values.length) return { type, enum: allowed };
    return this.refer(enumId, name, () => ({ ...(description ? { description } : {}), type, enum: values }));
  }

  /** The schema of a type; one the project declares goes to the components. */
  buildType(dataTypeId: string): Schema {
    const dataType = this.spec.dataTypes[dataTypeId];
    if (dataType === undefined) return {};
    if (dataType.isPredefined === true) return { ...SCALARS[dataType.name.toUpperCase()] };
    return this.refer(dataTypeId, dataType.name, () => {
      const fields = this.listFields(dataTypeId);
      const required = fields.filter(({ isRequired }) => isRequired).map(({ name }) => name.trim());
      return {
        ...(dataType.description ? { description: dataType.description } : {}),
        type: 'object',
        properties: Object.fromEntries(fields.map((field) => [field.name.trim(), this.buildField(field)])),
        ...(required.length > 0 ? { required } : {}),
      };
    });
  }

  listFields(dataTypeId: string): SpecField[] {
    return Object.values(this.spec.fields).filter(({ parentDataTypeId }) => parentDataTypeId === dataTypeId);
  }

  buildField(field: SpecField): Schema {
    const hasEnum = field.enumId !== undefined && this.spec.enums?.[field.enumId] !== undefined;
    const rules = buildRules(this.spec.dataTypes[field.dataTypeId]?.name ?? 'UNKNOWN', field);
    const single = hasEnum ? this.buildEnum(field.enumId!, field) : { ...this.buildType(field.dataTypeId), ...rules.value };
    const schema = field.isArray === true ? { type: 'array', items: single, ...rules.list } : single;
    const nullable = field.isNullable === true ? { anyOf: [schema, { type: 'null' }] } : schema;
    return { ...nullable, ...(field.description ? { description: field.description } : {}) };
  }
}

/** The fields of the type of a query or of the headers as parameters. */
const buildParameters = (components: Components, place: 'query' | 'header', dataType: ResolvedDataType | undefined): Schema[] =>
  (dataType === undefined ? [] : components.listFields(dataType.id)).map((field) => {
    const { description, ...schema } = components.buildField(field);
    return { name: field.name.trim(), in: place, required: field.isRequired, ...(description === undefined ? {} : { description }), schema };
  });

/** The parameters of a path; `names` are those the document uses, which another route may have set. */
function buildPathParameters(components: Components, endpoint: ResolvedEndpoint, names: string[]): Schema[] {
  const fields = endpoint.inputs.path === undefined ? [] : components.listFields(endpoint.inputs.path.id);
  return endpoint.path
    .flatMap((segment) => ('param' in segment ? [segment.param] : []))
    .map((param, index) => {
      const field = fields.find(({ name }) => name.trim() === param);
      return { name: names[index]!, in: 'path', required: true, schema: field === undefined ? { type: 'string' } : components.buildField(field) };
    });
}

function buildRequestBody(components: Components, { inputs }: ResolvedEndpoint): Schema | undefined {
  const [type, media] = inputs.form === undefined ? [inputs.body, 'application/json'] : [inputs.form, 'application/x-www-form-urlencoded'];
  return type === undefined ? undefined : { required: true, content: { [media]: { schema: components.buildType(type.id) } } };
}

function buildResponses(spec: Spec, components: Components, endpoint: ResolvedEndpoint): Schema {
  const responses: Record<string, Schema> = {};
  const describe = (status: number): string => STATUS_CODES[status] ?? `Status ${status}`;
  for (const { endpointId, dataTypeId, httpStatusCode = 200 } of Object.values(spec.endpointResponseDataTypeAssociations ?? {})) {
    if (endpointId === endpoint.id && dataTypeId === undefined) responses[httpStatusCode] = { description: describe(httpStatusCode) };
  }
  for (const { status, dataType, isArray } of [...(endpoint.success === undefined ? [] : [endpoint.success]), ...endpoint.others]) {
    const schema = components.buildType(dataType.id);
    responses[status] = { description: describe(status), content: { 'application/json': { schema: isArray ? { type: 'array', items: schema } : schema } } };
  }
  // A handler that says nothing answers 200.
  if (!Object.keys(responses).some((status) => Number(status) < 400)) responses[200] = { description: describe(200) };
  return responses;
}

// OpenAPI has a place for these methods only.
const METHODS = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);

const compareText = (left: string, right: string): number => (left < right ? -1 : left > right ? 1 : 0);

/** The OpenAPI document of one service, written from the model. */
export function buildDocument(ctx: PluginContext, serviceId: string, info: { title: string; description: string }, isChecked: boolean): Schema {
  const spec = ctx.specData as unknown as Spec;
  const components = new Components(spec);
  const asking = new Set(isChecked ? collectProtectedEndpoints(ctx.specData, serviceId).map(({ endpointId }) => endpointId) : []);
  const paths: Record<string, Record<string, Schema>> = {};
  // OpenAPI takes `/orders/{id}` and `/orders/{order}` for one path, so the first names count.
  const known = new Map<string, { path: string; names: string[] }>();
  const operationIds = new Set<string>();

  const inner = new Set(ctx.sharedApps?.[serviceId]?.innerEndpointIds);
  const endpoints = resolveServiceEndpoints(ctx.specData as EndpointSource, serviceId).filter(({ id }) => !inner.has(id)).map((endpoint) => ({
    endpoint,
    path: `/${endpoint.path.map((segment) => ('text' in segment ? segment.text : `{${segment.param}}`)).join('/')}`,
  }));
  endpoints.sort((left, right) => compareText(left.path, right.path) || compareText(left.endpoint.method, right.endpoint.method) || compareText(left.endpoint.id, right.endpoint.id));
  for (const { endpoint, path } of endpoints) {
    const method = endpoint.method.toLowerCase();
    if (!METHODS.has(method)) continue;
    const shape = endpoint.path.map((segment) => ('text' in segment ? `/${segment.text}` : '/{}')).join('');
    const target = known.get(shape) ?? { path, names: endpoint.path.flatMap((segment) => ('param' in segment ? [segment.param] : [])) };
    known.set(shape, target);

    let operationId = endpoint.name;
    for (let suffix = 2; operationIds.has(operationId); suffix += 1) operationId = `${endpoint.name}${suffix}`;
    operationIds.add(operationId);
    const parameters = [
      ...buildPathParameters(components, endpoint, target.names),
      ...buildParameters(components, 'query', endpoint.inputs.query),
      ...buildParameters(components, 'header', endpoint.inputs.headers),
    ];
    const requestBody = buildRequestBody(components, endpoint);
    paths[target.path] = {
      ...paths[target.path],
      [method]: {
        operationId,
        ...(endpoint.description ? { description: endpoint.description } : {}),
        ...(asking.has(endpoint.id) ? { security: [{ bearer: [] }] } : {}),
        ...(parameters.length > 0 ? { parameters } : {}),
        ...(requestBody === undefined ? {} : { requestBody }),
        responses: buildResponses(spec, components, endpoint),
      },
    };
  }

  const schemas = Object.fromEntries(Object.entries(components.schemas).sort(([left], [right]) => compareText(left, right)));
  return {
    openapi: '3.1.0',
    info: { ...info, version: '1.0' },
    paths,
    components: { schemas, ...(isChecked ? { securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } } : {}) },
  };
}
