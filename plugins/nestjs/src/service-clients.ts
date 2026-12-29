import { type AppUnit, HELPERS, type PluginContext, type ResolvedEndpoint, resolveServiceEndpoints } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { createTypeScriptWriter, type TypeScriptWriter } from '@genara-io/plugin-sdk/writer';
import { DateFields } from './client-types.js';
import { buildParameters, buildReturnType, useType } from './resources/render.js';
import { buildDtoNames, buildHandlerNames, buildRoutePath, httpCodeOf, listPathNames } from './template/controller.js';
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
  /** `isForUser`: a route of this app makes the call, so it goes on for the user. What only functions call, the app calls as itself. */
  endpoints: { endpoint: ResolvedEndpoint; method: string; isForUser: boolean }[];
  /** The own endpoints that call it. */
  callers: Set<string>;
};

/** The variables an app reads to get tokens for other apps. */
export const TOKEN_VARIABLES = [
  { name: 'AUTH_TOKEN_URL', description: 'The token endpoint of the issuer; this app gets its tokens for other services there.' },
  { name: 'AUTH_CLIENT_SECRET', description: 'The secret of this app at the token endpoint.', kind: 'secret' as const },
];

const buildKeyStart = (app: AppUnit): string => HELPERS.kebab(app.name).toUpperCase().replaceAll('-', '_');

/** The variable with the address of an app, spelled as Helm and Docker Compose spell it. */
export const buildUrlKey = (app: AppUnit): string => `${buildKeyStart(app)}_URL`;

/** The variable with the time an app has for an answer. */
export const buildTimeoutKey = (app: AppUnit): string => `${buildKeyStart(app)}_TIMEOUT_MS`;

/** The variables for the calls to other apps that `.env-example` lists: Helm and Docker Compose set the addresses, and every limit has a default. */
export const listCallVariables = (clients: ServiceClient[]): { name: string; description: string }[] =>
  [...new Map(clients.map(({ app }) => [app.name, app])).values()].flatMap((app) => [
    { name: buildUrlKey(app), description: `The address of ${app.name}.` },
    { name: buildTimeoutKey(app), description: `How long a call to ${app.name} may take, in milliseconds; 10000 without a value.` },
  ]);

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
        endpoints: all.filter((endpoint) => endpoints.has(endpoint.id)).map((endpoint) => ({ endpoint, method: methods.get(endpoint)!, isForUser: [...endpoints.get(endpoint.id)!].some((id) => spec.endpoints?.[id] !== undefined) })),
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

/** What turns the JSON of an answer into its data type: dates are text in JSON. A class or a schema reads them itself. */
function buildReader(file: TypeScriptWriter, endpoint: ResolvedEndpoint, plugins: PluginInput, dates: DateFields): string | undefined {
  const type = endpoint.success?.dataType;
  if (type === undefined || type.isPredefined) return undefined;
  const { validation } = declarationFor(type.id, plugins);
  if (validation === 'class-validator') return `${file.use('./call-service', 'readClass')}(${useType(file, type, plugins, false, '..')}, answer)`;
  if (validation !== 'schema') {
    const fields = dates.find(type);
    return fields && `${file.use('./call-service', 'readDates')}(answer, ${fields})`;
  }
  const schema = file.use(`../dto/${HELPERS.kebab(type.name)}.dto`, buildDtoNames(type, plugins)[1]!);
  return endpoint.success!.isArray ? `${file.use('./call-service', 'readSchemaList')}(${schema}, answer)` : `${file.use('./call-service', 'readSchema')}(${schema}, answer)`;
}

function clientTs(spec: Spec, client: ServiceClient, plugins: PluginInput, isUserNamed: boolean): string {
  const file = createTypeScriptWriter().declare(client.className);
  for (const { endpoint } of client.endpoints) {
    buildReturnType(file, spec, endpoint, plugins, false, '..');
    buildParameters(file, endpoint, plugins, true, '..');
  }
  const dates = new DateFields(spec);
  const readers = new Map(client.endpoints.map(({ endpoint }) => [endpoint, httpCodeOf(spec, endpoint) === 204 ? undefined : buildReader(file, endpoint, plugins, dates)]));
  file.wrap('const SERVICE = { ', [`service: ${TYPESCRIPT.stringLiteral(client.service)}`, `urlKey: '${buildUrlKey(client.app)}'`, `timeoutKey: '${buildTimeoutKey(client.app)}'`], ' };');
  dates.write(file);
  file.line();
  file.line(`/** Calls ${client.service.replaceAll('*/', '')}, only the routes the model connects this app with. */`);
  file.line(`@${file.use('@nestjs/common', 'Injectable')}()`);
  file.line(`export class ${client.className} {`);
  file.indent(() => {
    if (client.isChecked) {
      file.line(`constructor(private readonly tokens: ${file.use('./service-tokens', 'ServiceTokens')}) {}`);
      file.line();
    }
    client.endpoints.forEach(({ endpoint, method, isForUser }, index) => {
      if (index > 0) file.line();
      const parameters = buildParameters(file, endpoint, plugins, true, '..');
      const named = parameters.slice(0, listPathNames(endpoint).length).map((parameter) => parameter.name);
      const inputs = ([['query', 'query'], ['headers', 'headers'], ['form', 'formdata'], ['body', 'body']] as const)
        .filter(([slot]) => endpoint.inputs[slot] !== undefined)
        .map(([slot, name]) => (slot === name ? name : `${slot}: ${name}`));
      const signal = TYPESCRIPT.uniqueName('signal', new Set(parameters.map((parameter) => parameter.name)));
      const route = TYPESCRIPT.stringLiteral(`${client.prefix === '' ? '' : `/${client.prefix}`}${buildRoutePath(endpoint.path)}`);
      const fields = [`method: '${endpoint.method}'`, `route: ${route}`, `path: ${buildPath(file, client, endpoint, named)}`, ...inputs, signal === 'signal' ? signal : `signal: ${signal}`];
      const answers = httpCodeOf(spec, endpoint) !== 204;
      const type = buildReturnType(file, spec, endpoint, plugins, false, '..');
      const reader = readers.get(endpoint);
      file.wrap(`async ${method}(`, [...parameters.map((parameter) => `${parameter.name}: ${parameter.type}`), `${signal}?: AbortSignal`], `): Promise<${type}> {`);
      file.indent(() => {
        const token = client.isChecked ? `, () => this.tokens.${isUserNamed && !isForUser ? 'getOwnToken' : 'getToken'}('${HELPERS.kebab(client.app.name)}')` : '';
        file.wrap(`${answers ? 'const answer = ' : ''}await ${file.use('./call-service', 'callService')}(SERVICE, { `, fields, ` }${token});`);
        if (!answers) return;
        // Only a schema says itself what it returns.
        const isTyped = type === 'unknown' || reader?.startsWith('readSchema') === true;
        file.line(`return ${reader ?? 'answer'}${isTyped ? '' : ` as ${type}`};`);
      });
      file.line('}');
    });
  });
  file.line('}');
  return file.toString();
}

const CALL_SERVICE = `import { HttpException, Logger } from '@nestjs/common';
READ_CLASS_IMPORT
type Service = { service: string; urlKey: string; timeoutKey: string };

type ServiceRequest = {
  method: string;
  /** The path without its values, for the log: a value may be the id of a person. */
  route: string;
  path: string;
  query?: object;
  headers?: object;
  form?: object;
  body?: unknown;
  /** Ends the call before its time is over. */
  signal?: AbortSignal;
};

// A service that does not answer must not hold the request that waits for it.
const TIMEOUT_MS = 10_000;

// The longest a timer can run; one with more time would fire at once.
const MAX_TIMEOUT_MS = 2_147_483_647;

const logger = new Logger('ServiceClients');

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

/** The time a service has for its answer, from its variable. */
export function readTimeout(key: string): number {
  const text = process.env[key];
  if (!text) return TIMEOUT_MS;
  const timeout = Number(text);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > MAX_TIMEOUT_MS) throw new Error(\`\${key} is "\${text}", not a whole number of milliseconds from 1 to \${MAX_TIMEOUT_MS}\`);
  return timeout;
}

/** The code of an error, such as ECONNREFUSED: fetch has it in the cause. A call that took too long has the name TimeoutError. */
function findCode(error: unknown): string {
  for (let cause = error; cause instanceof Error; cause = cause.cause) {
    if ('code' in cause && typeof cause.code === 'string') return cause.code;
  }
  return error instanceof Error ? error.name : 'unknown';
}

/** Waits until the signal ends it. The token still arrives then: other calls of the request may wait for the same one. */
async function waitForToken<T>(getToken: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return getToken();
  signal.throwIfAborted();
  let stop = (): void => undefined;
  const end = new Promise<never>((_resolve, reject) => {
    stop = () => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
  });
  return Promise.race([getToken(), end]).finally(() => signal.removeEventListener('abort', stop));
}

/** Sends one request and returns the body of the answer; \`getToken\` is there for a service that asks for a token. */
export async function callService({ service, urlKey, timeoutKey }: Service, request: ServiceRequest, getToken?: () => Promise<string>): Promise<unknown> {
  const base = process.env[urlKey];
  if (!base) throw new Error(\`\${urlKey} is not set: the address of \${service}\`);
  const timeout = readTimeout(timeoutKey);
  const query = new URLSearchParams(toPairs(request.query ?? {})).toString();
  const headers = new Headers(toPairs(request.headers ?? {}));
  if (request.body !== undefined) headers.set('content-type', 'application/json');

  if (getToken) {
    const token = await waitForToken(getToken, request.signal).catch((cause: unknown) => {
      throw new ServiceCallError(service, 'the issuer gave no token for it', undefined, undefined, cause);
    });
    headers.set('authorization', \`Bearer \${token}\`);
  }

  // Without the slashes at its end: the path starts with one.
  const address = base.replace(/\\/+$/, '');
  const limit = AbortSignal.timeout(timeout);
  const signal = request.signal ? AbortSignal.any([limit, request.signal]) : limit;
  let response: Response;
  let text: string;
  try {
    response = await fetch(\`\${address}\${request.path}\${query ? \`?\${query}\` : ''}\`, {
      method: request.method,
      headers,
      body: request.form ? new URLSearchParams(toPairs(request.form)) : request.body === undefined ? undefined : JSON.stringify(request.body),
      signal,
    });
    text = await response.text();
  } catch (error) {
    // A connection that was cut off only says so: the signal knows why.
    const cause: unknown = signal.aborted ? signal.reason : error;
    const code = findCode(cause);
    // Not for a caller that no longer wants the answer: the service did nothing wrong.
    if (!request.signal?.aborted || code === 'TimeoutError') logger.error(\`\${service}: no answer to \${request.method} \${request.route}: \${code}\`);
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

const READ_DATES = `
/** The fields of a type that hold a date, or a type with one. */
export type DateFields = { [field: string]: true | (() => DateFields) };

const readDate = (value: unknown): unknown => (value === null || value === undefined ? value : Array.isArray(value) ? value.map(readDate) : new Date(value as string));

/** The answer with its dates; a list is read item by item. */
export function readDates(answer: unknown, fields: DateFields): unknown {
  if (Array.isArray(answer)) return answer.map((item) => readDates(item, fields));
  if (typeof answer !== 'object' || answer === null) return answer;
  const dates = Object.entries(answer).flatMap(([name, value]): [string, unknown][] => {
    const inner = Object.hasOwn(fields, name) ? fields[name] : undefined;
    return inner === undefined ? [] : [[name, inner === true ? readDate(value) : readDates(value, inner())]];
  });
  return { ...answer, ...Object.fromEntries(dates) };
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

/** `isUserNamed`: some calls go on for the user; `hasOwnCalls`: others the app makes as itself. */
const buildServiceTokens = (clientId: string, isUserNamed: boolean, hasOwnCalls: boolean): string => `import { Injectable } from '@nestjs/common';
${isUserNamed ? "import { AuthenticationContext } from '@nestjs/authentication';\n" : ''}import { OAuth2Client, OAuth2Fetch${isUserNamed ? ', type OAuth2Token' : ''} } from '@badgateway/oauth2-client';
${isUserNamed ? "import { type Caller, readToken } from '../access-control/token.provider';\n" : ''}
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
  isUserNamed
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

${hasOwnCalls ? '  /** For a call no route makes, only a function: this app is the one that acts, whoever is waiting. */\n  ' : '  private '}getOwnToken(audience: string): Promise<string> {`
    : `
  /** A token of this app: none of its calls goes on for a user. */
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
  const keys = [...new Set(clients.map((client) => buildTimeoutKey(client.app)))];
  return `import { Module } from '@nestjs/common';
import { readTimeout } from './call-service';
${clients.map((client) => `import { ${client.className} } from './${client.file}.client';\n`).join('')}${hasTokens ? "import { ServiceTokens } from './service-tokens';\n" : ''}
/** A client per service this app calls. */
@Module({
  providers: [${[...(hasTokens ? ['ServiceTokens'] : []), ...names].join(', ')}],
  exports: [${names.join(', ')}],
})
export class ServiceClientsModule {
  constructor() {
    // A wrong time limit stops the app at its start, not the first call that needs it.
    for (const key of [${keys.map((key) => `'${key}'`).join(', ')}]) readTimeout(key);
  }
}
`;
}

export const needsTokens = (clients: ServiceClient[]): boolean => clients.some((client) => client.isChecked);

/** Whether an app that checks its callers makes a call for one of them; a route makes it, and the other service asks for a token. */
export const namesUsers = (clients: ServiceClient[]): boolean => clients.some(({ isChecked, endpoints }) => isChecked && endpoints.some(({ isForUser }) => isForUser));

const actsAlone = (clients: ServiceClient[]): boolean => clients.some(({ isChecked, endpoints }) => isChecked && endpoints.some(({ isForUser }) => !isForUser));

/** The names of the model on the way to the other service, those of the code on the way back. */
const useFieldNames = (source: string): string =>
  source
    .replace("from '@nestjs/common';\n", "from '@nestjs/common';\nimport { toCode, toModel, toModelName } from '../utils/field-names';\n")
    .replace('[key, toText(item)]', '[toModelName(key), toText(item)]')
    .replace('JSON.stringify(request.body)', 'JSON.stringify(request.body, toModel)')
    .replace('JSON.parse(text)', 'JSON.parse(text, toCode)');

/** The clients of an app and what they share, by path below the app. */
export function serviceClientFiles(spec: Spec, unit: AppUnit, clients: ServiceClient[], plugins: PluginInput, isCallerKnown: boolean, isRenaming = false): [string, string][] {
  const isUserNamed = isCallerKnown && namesUsers(clients);
  const files = clients.map((client): [string, string] => [`src/service-clients/${client.file}.client.ts`, clientTs(spec, client, plugins, isUserNamed)]);
  const uses = (name: string): boolean => files.some(([, content]) => content.includes(`${name}(`));
  const [readsClass, readsList] = [uses('readClass'), uses('readSchemaList')];
  const shared = [
    CALL_SERVICE.replace('READ_CLASS_IMPORT\n', readsClass ? "import { plainToInstance } from 'class-transformer';\n\n" : '\n'),
    uses('readDates') ? READ_DATES : '',
    readsClass ? READ_CLASS : '',
    readsList || uses('readSchema') ? READ_SCHEMA : '',
    readsList ? READ_SCHEMA_LIST : '',
  ].join('');
  return [
    ...files,
    ['src/service-clients/call-service.ts', isRenaming ? useFieldNames(shared) : shared],
    ...(needsTokens(clients) ? [['src/service-clients/service-tokens.ts', buildServiceTokens(HELPERS.kebab(unit.name), isUserNamed, actsAlone(clients))] as [string, string]] : []),
    ['src/service-clients/service-clients.module.ts', buildModule(clients, needsTokens(clients))],
  ];
}

/** The section of the README about the calls to other services. */
export function describeClients(unit: AppUnit, clients: ServiceClient[], isCallerKnown: boolean): string {
  const lines = clients.map((client) => `- ${client.service}: its address in \`${buildUrlKey(client.app)}\`, the milliseconds a call may take in \`${buildTimeoutKey(client.app)}\` (10000 without it)`);
  const tokens = `
A service that checks its callers gets a token from \`AUTH_TOKEN_URL\`, where this app is the client \`${HELPERS.kebab(unit.name)}\`
with \`AUTH_CLIENT_SECRET\`. ${isCallerKnown && namesUsers(clients) ? `While a request with a token is handled, that token is exchanged for one of the other
service (RFC 8693): \`sub\` stays the user, and \`act\` has to name this app, or the other service refuses the call. Outside such a
request${actsAlone(clients) ? ', and for what only functions call,' : ''} the app shows a token of its own.` : `It is a token of the app itself: ${isCallerKnown ? 'only functions call other services, no route does' : 'it checks no tokens'}, so it has no user to name.`}
`;
  return `
## Calls to other services

${lines.join('\n')}
${needsTokens(clients) ? tokens : ''}`;
}
