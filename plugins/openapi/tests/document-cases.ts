import { Validator } from '@seriousme/openapi-schema-validator';

// What every framework has to show of the project in document-fixture.ts, and to whom; plugins/gin of the monorepo runs the same cases.

type Schema = Record<string, unknown>;
type Operation = { operationId?: string; security?: unknown[]; parameters?: { name: string; in: string; schema: Schema }[]; requestBody?: { content: Record<string, { schema: Schema }> }; responses: Record<string, { content?: Record<string, { schema: Schema }> }> };
export type Document = { openapi: string; info: { title: string }; security?: unknown[]; paths: Record<string, Record<string, Operation>>; components: { schemas: Record<string, Schema>; securitySchemes?: Record<string, Schema> } };

/** The paths a document could leave an app by, in every framework; one that serves more adds its own. */
export const DOCUMENT_PATHS = ['/docs-json', '/docs-json/', '/DOCS-JSON', '//docs-json', '/docs', '/docs/', '/DOCS', '//docs', '/redoc', '/openapi.json', '/v3/api-docs', '/v3/api-docs.yaml', '/swagger-ui.html'];

/** The tokens of startIssuer that let nobody in, by name. */
export const REFUSED_TOKENS = ['none', 'expired', 'wrong issuer', 'wrong audience', 'foreign key', 'alg none', 'no token at all'];

/** The paths whose answer holds a route of the document. */
export async function listLeaks(base: string, paths: string[], token: string | undefined): Promise<string[]> {
  const answers = await Promise.all(paths.map(async (path) => (await fetch(base + path, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } })).text()));
  return paths.filter((_, index) => ['listProducts', 'browse'].some((name) => answers[index]!.includes(name)));
}

export async function readDocument(base: string, token: string | undefined): Promise<{ status: number; document: Document | undefined }> {
  const answer = await fetch(`${base}/docs-json`, { headers: token === undefined ? {} : { authorization: `Bearer ${token}` } });
  return { status: answer.status, document: answer.ok ? ((await answer.json()) as Document) : undefined };
}

/** What a validator says against a document, undefined for a valid one. */
export async function findErrors(document: Document): Promise<unknown> {
  const result = await new Validator().validate(structuredClone(document));
  return result.valid ? undefined : result.errors;
}

/** `GET /orders: createOrder, asks for a token` for every route; the security of the document counts where a route says nothing. */
export const listRoutes = (document: Document): string[] =>
  Object.entries(document.paths)
    .flatMap(([path, operations]) => Object.entries(operations).map(([method, { operationId, security = document.security ?? [] }]) => `${method.toUpperCase()} ${path}: ${operationId}${security.length > 0 ? ', asks for a token' : ''}`))
    .sort();

export const ORDERS_ROUTES = [
  'DELETE /orders/{id}: deleteOrder, asks for a token',
  'GET /orders/export: exportOrders, asks for a token',
  'GET /orders/unused: unused, asks for a token',
  'GET /orders: listOrders, asks for a token',
  'GET /products: listProducts',
  'POST /orders: createOrder, asks for a token',
  'PUT /orders/hook: hook, asks for a token',
  'PUT /orders/{id}/paid: markPaid, asks for a token',
];
export const CATALOG_ROUTES = ['GET /browse: browse', 'GET /draft: draft'];

const RULES = ['format', 'pattern', 'minimum', 'maximum', 'maxLength', 'minItems', 'maxItems', 'enum'];

/** A schema with what it refers to in one piece: references, and the parts a framework splits a nullable or described type into. */
function flatten(document: Document, schema: Schema): Schema {
  const { $ref, allOf, anyOf, ...own } = schema as Schema & { $ref?: string; allOf?: Schema[]; anyOf?: Schema[] };
  const parts = [...($ref === undefined ? [] : [document.components.schemas[$ref.slice($ref.lastIndexOf('/') + 1)]!]), ...(allOf ?? []), ...(anyOf ?? []).filter(({ type }) => type !== 'null')];
  return Object.assign({}, ...parts.map((part) => flatten(document, part)), own) as Schema;
}

function readRules(document: Document, schema: Schema): Schema {
  const flat = flatten(document, schema);
  return Object.fromEntries(RULES.flatMap((name) => (flat[name] === undefined || (name === 'format' && String(flat[name]).startsWith('int')) ? [] : [[name, flat[name]]])));
}

/** The rules of the fields of an object, and which have to be there. */
function readObject(document: Document, schema: Schema): { required: string[]; fields: Record<string, Schema> } {
  const { properties = {}, required = [] } = flatten(document, schema) as { properties?: Record<string, Schema>; required?: string[] };
  return { required: [...required].sort(), fields: Object.fromEntries(Object.entries(properties).map(([name, field]) => [name, readRules(document, field)])) };
}

const STATES = { enum: ['open', 'in-transit', 'closed'] };

/** Types, enums and rules of createOrder and listOrders. */
export const ORDERS_TYPES = {
  newOrder: {
    required: ['code', 'customer_email', 'lines', 'priority'],
    fields: { customer_email: { format: 'email', maxLength: 120 }, code: { pattern: '^[A-Z]{3}$' }, note: {}, priority: { enum: [1, 2] }, lines: { minItems: 1, maxItems: 20 } } as Record<string, Schema>,
  },
  line: { required: ['quantity', 'sku'], fields: { sku: {}, quantity: { minimum: 1, maximum: 99 } } },
  created: { required: ['order_id', 'state'], fields: { order_id: {}, state: STATES } },
  listed: { required: ['order_id', 'state'], fields: { order_id: {}, state: STATES } },
  filter: { page_size: { minimum: 1, maximum: 100 }, state: STATES },
};

export function readTypes(document: Document): typeof ORDERS_TYPES {
  const { post, get } = document.paths['/orders']! as { post: Operation; get: Operation };
  const pickSchema = (content: Record<string, { schema: Schema }> | undefined): Schema => Object.values(content ?? {})[0]?.schema ?? {};
  const body = pickSchema(post.requestBody?.content);
  const lines = flatten(document, (flatten(document, body).properties as Record<string, Schema>).lines!);
  return {
    newOrder: readObject(document, body),
    line: readObject(document, lines.items as Schema),
    created: readObject(document, pickSchema(post.responses['201']?.content)),
    listed: readObject(document, flatten(document, pickSchema(get.responses['200']?.content)).items as Schema),
    filter: Object.fromEntries((get.parameters ?? []).filter((parameter) => parameter.in === 'query').map(({ name, schema }) => [name, readRules(document, schema)])),
  } as typeof ORDERS_TYPES;
}
