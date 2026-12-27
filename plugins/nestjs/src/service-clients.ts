import { type AppUnit, HELPERS, type PluginContext, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { buildParameters, buildReturnType, useType } from './resources/render.js';
import { buildDtoNames, buildHandlerNames, httpCodeOf, listPathNames } from './template/controller.js';
import { declarationFor } from './template/declaration.js';
import type { PluginInput } from './template/plugin-input.js';

type Spec = PluginContext['specData'];

/** The endpoints of one service that an app calls over HTTP, with the class that calls them. */
export type ServiceClient = {
  className: string;
  field: string;
  /** The name of its file, such as `orders`. */
  file: string;
  service: string;
  /** The app the service runs in: its address and its name as an audience. */
  app: AppUnit;
  /** What stands in front of its routes in the app of a workload. */
  prefix: string;
  /** The app asks for a token. */
  isChecked: boolean;
  endpoints: { endpoint: ResolvedEndpoint; method: string }[];
  /** The own endpoints that call it. */
  callers: Set<string>;
};

/** The variables an app reads to get tokens for other apps. */
export const TOKEN_VARIABLES = [
  { name: 'AUTH_TOKEN_URL', description: 'The token endpoint of the issuer; this app gets its tokens for other services there.' },
  { name: 'AUTH_CLIENT_SECRET', description: 'The secret of this app at the token endpoint.', kind: 'secret' as const },
];

/** The variable with the address of an app, spelled as Helm and Docker Compose spell it. */
export const buildUrlKey = (app: AppUnit): string => `${HELPERS.kebab(app.name).toUpperCase().replaceAll('-', '_')}_URL`;

/** The calls that leave an app for a service of another one, a client per service, as the connections say it. */
export function planServiceClients(spec: Spec, unit: AppUnit, units: AppUnit[], checked: Set<AppUnit>): ServiceClient[] {
  const own = new Set(unit.serviceIds);
  const called = new Map<string, Map<string, Set<string>>>();
  for (const { from, to } of Object.values(spec.connections ?? {})) {
    if (to.type !== 'endpoint' || (from.type !== 'endpoint' && from.type !== 'function')) continue;
    const callee = spec.endpoints?.[to.id]?.serviceId;
    const caller = (from.type === 'endpoint' ? spec.endpoints : spec.functions)?.[from.id]?.serviceId;
    if (callee === undefined || caller === undefined || !own.has(caller) || own.has(callee) || !spec.services[callee]) continue;
    const endpoints = called.get(callee) ?? new Map<string, Set<string>>();
    called.set(callee, endpoints.set(to.id, (endpoints.get(to.id) ?? new Set()).add(from.id)));
  }
  return [...called]
    .map(([serviceId, endpoints]) => {
      const { name } = spec.services[serviceId]!;
      const app = units.find((entry) => entry.serviceIds.includes(serviceId))!;
      // Named over all endpoints of the service: another call never renames a method.
      const all = resolveServiceEndpoints(spec, serviceId);
      const methods = buildHandlerNames(all);
      const className = `${TYPESCRIPT.className(name, 'Service')}Client`;
      return {
        className,
        field: `${TYPESCRIPT.parameterName(name, 'service')}Client`,
        file: HELPERS.kebab(name),
        service: name,
        app,
        prefix: app.grouped ? HELPERS.kebab(name) : '',
        isChecked: checked.has(app),
        endpoints: all.filter((endpoint) => endpoints.has(endpoint.id)).map((endpoint) => ({ endpoint, method: methods.get(endpoint)! })),
        callers: new Set([...endpoints.values()].flatMap((ids) => [...ids])),
      };
    })
    .sort((left, right) => (left.file < right.file ? -1 : 1));
}

// A route of the spec inside a template literal: a backtick, a backslash and ${ would end or change the text.
const escapeTemplate = (text: string): string => text.replace(/[\\`]|\$\{/g, '\\$&');

function buildPath(file: TypeScriptWriter, client: ServiceClient, endpoint: ResolvedEndpoint, named: string[]): string {
  const values = [...named];
  const segments = endpoint.path.map((segment) => {
    if ('text' in segment) return escapeTemplate(segment.text);
    return `\${${values.shift() ?? `params[${TYPESCRIPT.stringLiteral(segment.param)}]`}}`;
  });
  return `${file.use('./call-service', 'path')}\`/${[...(client.prefix === '' ? [] : [client.prefix]), ...segments].join('/')}\``;
}

/** What turns the JSON of an answer into its data type: dates are text in JSON, and a class or a schema reads them. */
function buildReader(file: TypeScriptWriter, endpoint: ResolvedEndpoint, plugins: PluginInput): string | undefined {
  const type = endpoint.success?.dataType;
  if (type === undefined || type.isPredefined) return undefined;
  const { validation } = declarationFor(type.id, plugins);
  if (validation === 'class-validator') return `${file.use('./call-service', 'readClass')}(${useType(file, type, plugins, false, '..')}, answer)`;
  if (validation !== 'schema') return undefined;
  const schema = file.use(`../dto/${HELPERS.kebab(type.name)}.dto`, buildDtoNames(type, plugins)[1]!);
  return endpoint.success!.isArray ? `${file.use('./call-service', 'readSchemaList')}(${schema}, answer)` : `${file.use('./call-service', 'readSchema')}(${schema}, answer)`;
}

function clientTs(spec: Spec, client: ServiceClient, plugins: PluginInput): string {
  const file = createTypeScriptWriter().declare(client.className);
  for (const { endpoint } of client.endpoints) {
    buildReturnType(file, spec, endpoint, plugins, false, '..');
    buildParameters(file, endpoint, plugins, true, '..');
  }
  const target = `{ service: ${TYPESCRIPT.stringLiteral(client.service)}, urlKey: '${buildUrlKey(client.app)}' }`;
  file.line(`const SERVICE = ${target};`);
  file.line();
  file.line(`/** Calls ${client.service.replaceAll('*/', '')}, only the routes the model connects this app with. */`);
  file.line(`@${file.use('@nestjs/common', 'Injectable')}()`);
  file.line(`export class ${client.className} {`);
  file.indent(() => {
    if (client.isChecked) {
      file.line(`constructor(private readonly tokens: ${file.use('./service-tokens', 'ServiceTokens')}) {}`);
      file.line();
    }
    client.endpoints.forEach(({ endpoint, method }, index) => {
      if (index > 0) file.line();
      const parameters = buildParameters(file, endpoint, plugins, true, '..');
      const named = parameters.slice(0, listPathNames(endpoint).length).map((parameter) => parameter.name);
      const inputs = ([['query', 'query'], ['headers', 'headers'], ['form', 'formdata'], ['body', 'body']] as const)
        .filter(([slot]) => endpoint.inputs[slot] !== undefined)
        .map(([slot, name]) => (slot === name ? name : `${slot}: ${name}`));
      const fields = [`method: '${endpoint.method}'`, `path: ${buildPath(file, client, endpoint, named)}`, ...inputs];
      const answers = httpCodeOf(spec, endpoint) !== 204;
      const type = buildReturnType(file, spec, endpoint, plugins, false, '..');
      const reader = answers ? buildReader(file, endpoint, plugins) : undefined;
      file.wrap(`async ${method}(`, parameters.map((parameter) => `${parameter.name}: ${parameter.type}`), `): Promise<${type}> {`);
      file.indent(() => {
        const token = client.isChecked ? `, () => this.tokens.getToken('${HELPERS.kebab(client.app.name)}')` : '';
        file.wrap(`${answers ? 'const answer = ' : ''}await ${file.use('./call-service', 'callService')}(SERVICE, { `, fields, ` }${token});`);
        if (!answers) return;
        const isChanged = reader !== undefined || type === 'unknown';
        file.line(`return ${reader ?? 'answer'}${isChanged ? (reader?.startsWith('readClass') ? ` as ${type}` : '') : ` as ${type}`};`);
      });
      file.line('}');
    });
  });
  file.line('}');
  return file.toString();
}

const CALL_SERVICE = `import { HttpException } from '@nestjs/common';
READ_CLASS_IMPORT
type Service = { service: string; urlKey: string };

type ServiceRequest = {
  method: string;
  path: string;
  query?: object;
  headers?: object;
  form?: object;
  body?: unknown;
};

// A service that does not answer must not hold the request that waits for it.
const TIMEOUT_MS = 10_000;

/**
 * A call to another service that failed: \`answeredStatus\` and \`answer\` are what it said, both undefined when it said
 * nothing. A route that lets the error through answers 502 and tells its caller no more than that.
 */
export class ServiceCallError extends HttpException {
  constructor(
    readonly service: string,
    reason: string,
    readonly answeredStatus?: number,
    readonly answer?: unknown,
    cause?: unknown,
  ) {
    super('Bad Gateway', 502, { cause });
    this.message = \`\${service}: \${reason}\`;
  }
}

/** The path of a route with its values encoded. An empty value, \`.\` or \`..\` would lead to another route. */
export function path(parts: TemplateStringsArray, ...values: unknown[]): string {
  return String.raw(
    { raw: parts },
    ...values.map((value) => {
      const text = String(value ?? '');
      if (text === '' || text === '.' || text === '..') throw new TypeError(\`"\${text}" cannot stand in a path\`);
      return encodeURIComponent(text);
    }),
  );
}

const toText = (value: unknown): string => (value instanceof Date ? value.toISOString() : String(value));

/** The fields of an object as text pairs: one pair per item of a list, none for a missing value. */
const toPairs = (fields: object): [string, string][] =>
  Object.entries(fields).flatMap(([key, value]) =>
    (Array.isArray(value) ? value : [value]).filter((item) => item !== undefined && item !== null).map((item): [string, string] => [key, toText(item)]),
  );

/** Sends one request and returns the body of the answer; \`getToken\` is there for a service that asks for a token. */
export async function callService({ service, urlKey }: Service, request: ServiceRequest, getToken?: () => Promise<string>): Promise<unknown> {
  const base = process.env[urlKey];
  if (!base) throw new Error(\`\${urlKey} is not set: the address of \${service}\`);
  const query = new URLSearchParams(toPairs(request.query ?? {})).toString();
  const headers = new Headers(toPairs(request.headers ?? {}));
  if (request.body !== undefined) headers.set('content-type', 'application/json');

  if (getToken) {
    const token = await getToken().catch((cause: unknown) => {
      throw new ServiceCallError(service, 'the issuer gave no token for it', undefined, undefined, cause);
    });
    headers.set('authorization', \`Bearer \${token}\`);
  }

  // Without the slashes at its end: the path starts with one.
  const address = base.replace(/\\/+$/, '');
  let response: Response;
  let text: string;
  try {
    response = await fetch(\`\${address}\${request.path}\${query ? \`?\${query}\` : ''}\`, {
      method: request.method,
      headers,
      body: request.form ? new URLSearchParams(toPairs(request.form)) : request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    text = await response.text();
  } catch (cause) {
    throw new ServiceCallError(service, \`no answer to \${request.method} \${request.path}\`, undefined, undefined, cause);
  }

  let answer: unknown = text === '' ? undefined : text;
  if (text !== '' && response.headers.get('content-type')?.includes('json')) {
    try {
      answer = JSON.parse(text);
    } catch (cause) {
      throw new ServiceCallError(service, \`no JSON in the answer to \${request.method} \${request.path}\`, response.status, text, cause);
    }
  }
  if (!response.ok) throw new ServiceCallError(service, \`\${response.status} to \${request.method} \${request.path}\`, response.status, answer);
  return answer;
}
`;

const READ_CLASS = `
/** The answer as an instance of its class, a list as a list of them. */
export const readClass = <T extends object>(type: new () => T, answer: unknown): T | T[] => plainToInstance(type, answer as T | T[]);
`;

/** Reads JSON with the schema of its data type; `subject` is what the text calls it. */
const READ_SCHEMA = `
type Schema<T> = {
  '~standard': {
    validate: (value: unknown) => { value: T; issues?: undefined } | { issues: readonly unknown[] } | Promise<{ value: T; issues?: undefined } | { issues: readonly unknown[] }>;
  };
};

/** The answer as its schema reads it. */
export async function readSchema<T>(schema: Schema<T>, answer: unknown): Promise<T> {
  const result = await schema['~standard'].validate(answer);
  if (result.issues) throw new TypeError('the answer does not have the shape of its data type', { cause: result.issues });
  return result.value;
}
`;

const READ_SCHEMA_LIST = `
export async function readSchemaList<T>(schema: Schema<T>, answer: unknown): Promise<T[]> {
  if (!Array.isArray(answer)) throw new TypeError('the answer is no list');
  return Promise.all(answer.map((item) => readSchema(schema, item)));
}
`;

/** `isCallerKnown`: the app checks its own callers, so a call can go on in the name of the one it is working for. */
const buildServiceTokens = (clientId: string, isCallerKnown: boolean): string => `import { Injectable } from '@nestjs/common';
${isCallerKnown ? "import { AuthenticationContext } from '@nestjs/authentication';\n" : ''}import { OAuth2Client, OAuth2Fetch${isCallerKnown ? ', type OAuth2Token' : ''} } from '@badgateway/oauth2-client';
${isCallerKnown ? "import { type Caller, readToken } from '../access-control/token.provider';\n" : ''}
const readVariable = (key: string): string => {
  const value = process.env[key];
  if (!value) throw new Error(\`\${key} is not set: this app needs it to get its tokens for other services\`);
  return value;
};

/** The tokens this app shows to other services, each good for one of them only. */
@Injectable()
export class ServiceTokens {
  private readonly client = new OAuth2Client({
    clientId: '${clientId}',
    clientSecret: readVariable('AUTH_CLIENT_SECRET'),
    tokenEndpoint: readVariable('AUTH_TOKEN_URL'),
    fetch: ((input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000) })) as typeof fetch,
  });
  private readonly own = new Map<string, OAuth2Fetch>();
${
  isCallerKnown
    ? `  // Kept per request: the tokens of a caller are gone with the request it came with.
  private readonly exchanged = new WeakMap<Caller, Map<string, Promise<OAuth2Token>>>();

  constructor(private readonly authentication: AuthenticationContext<Caller>) {}

  /** In a request with a token: one that names its caller and this app. Else, such as in a cron job: one of this app alone. */
  async getToken(audience: string): Promise<string> {
    const caller = this.authentication.user;
    return caller === null ? this.getOwnToken(audience) : this.exchangeToken(caller, audience);
  }

  /** Trades the token of the caller for one that is good for the other service (RFC 8693). */
  private async exchangeToken(caller: Caller, audience: string): Promise<string> {
    const tokens = this.exchanged.get(caller) ?? new Map<string, Promise<OAuth2Token>>();
    this.exchanged.set(caller, tokens);
    let token = tokens.get(audience);
    if (token === undefined) {
      token = this.client.tokenExchange({
        subjectToken: readToken(caller),
        subjectTokenType: 'urn:ietf:params:oauth:token-type:access_token',
        audience,
      });
      tokens.set(audience, token);
      token.catch(() => tokens.delete(audience));
    }
    return (await token).accessToken;
  }

  private getOwnToken(audience: string): Promise<string> {`
    : `
  /** A token of this app: it checks no tokens itself, so it knows of no caller to name. */
  getToken(audience: string): Promise<string> {`
}
    const known = this.own.get(audience);
    if (known) return known.getAccessToken();
    const source = new OAuth2Fetch({
      client: this.client,
      getNewToken: () => this.client.clientCredentials({ extraParams: { audience } }),
      scheduleRefresh: false,
    });
    this.own.set(audience, source);
    return source.getAccessToken();
  }
}
`;

function buildModule(clients: ServiceClient[], hasTokens: boolean): string {
  const names = clients.map((client) => client.className);
  return `import { Module } from '@nestjs/common';
${clients.map((client) => `import { ${client.className} } from './${client.file}.client';\n`).join('')}${hasTokens ? "import { ServiceTokens } from './service-tokens';\n" : ''}
/** A client per service this app calls. */
@Module({
  providers: [${[...(hasTokens ? ['ServiceTokens'] : []), ...names].join(', ')}],
  exports: [${names.join(', ')}],
})
export class ServiceClientsModule {}
`;
}

export const needsTokens = (clients: ServiceClient[]): boolean => clients.some((client) => client.isChecked);

/** The clients of an app and what they share, by path below the app. */
export function serviceClientFiles(spec: Spec, unit: AppUnit, clients: ServiceClient[], plugins: PluginInput, isCallerKnown: boolean): [string, string][] {
  const files = clients.map((client): [string, string] => [`src/service-clients/${client.file}.client.ts`, clientTs(spec, client, plugins)]);
  const uses = (name: string): boolean => files.some(([, content]) => content.includes(`${name}(`));
  const [readsClass, readsList] = [uses('readClass'), uses('readSchemaList')];
  const shared = [
    CALL_SERVICE.replace('READ_CLASS_IMPORT\n', readsClass ? "import { plainToInstance } from 'class-transformer';\n\n" : '\n'),
    readsClass ? READ_CLASS : '',
    readsList || uses('readSchema') ? READ_SCHEMA : '',
    readsList ? READ_SCHEMA_LIST : '',
  ].join('');
  return [
    ...files,
    ['src/service-clients/call-service.ts', shared],
    ...(needsTokens(clients) ? [['src/service-clients/service-tokens.ts', buildServiceTokens(HELPERS.kebab(unit.name), isCallerKnown)] as [string, string]] : []),
    ['src/service-clients/service-clients.module.ts', buildModule(clients, needsTokens(clients))],
  ];
}

/** The section of the README about the calls to other services. */
export function describeClients(unit: AppUnit, clients: ServiceClient[], isCallerKnown: boolean): string {
  const lines = clients.map((client) => `- \`${client.className}\` calls ${client.service} at \`${buildUrlKey(client.app)}\`: ${client.endpoints.map(({ method }) => `\`${method}()\``).join(', ')}`);
  const tokens = `
A service that checks its callers gets a token from \`AUTH_TOKEN_URL\`, where this app is the client \`${HELPERS.kebab(unit.name)}\`
with \`AUTH_CLIENT_SECRET\`. ${isCallerKnown ? `While a request with a token is handled, that token is exchanged for one of the other
service (RFC 8693): \`sub\` stays the user, and \`act\` has to name this app, or the other service refuses the call. Outside such a
request the app shows a token of its own.` : `It is a token of the app itself: it checks no tokens, so it has no user to name.`}
`;
  return `
## Calls to other services

A class per service in \`src/service-clients\`; take it in the constructor of a service.

${lines.join('\n')}

A failed call throws \`ServiceCallError\` with the status and the body of the answer; a route that lets it through answers 502.
${needsTokens(clients) ? tokens : ''}`;
}
