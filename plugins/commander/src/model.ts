import type { PluginContext } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';

// The command line apps one run writes, read off the spec: no file content here, only names, words and fields.

type Spec = PluginContext['specData'];
type Endpoint = NonNullable<Spec['endpoints']>[string];
type Field = NonNullable<Spec['fields']>[string];

export type ValueKind = 'string' | 'number' | 'boolean' | 'json';

/** One input of a command: an option `--flag`, or a positional argument. */
export type InputModel = {
  /** The key in the args object: the field name. */
  key: string;
  /** The word on the command line: kebab-case of the field name. */
  flag: string;
  description: string;
  kind: ValueKind;
  array: boolean;
  required: boolean;
  /** The word an option's value shows in help, from `--name <word>: text`; without one the help shows the flag's own name. */
  placeholder?: string;
  /** The environment variable that gives the value when the command line does not. */
  env?: string;
};

/** For a REST client command: the call it makes. */
export type CallModel = {
  method: string;
  /** The full path with the service's base URL, `:name` for each path parameter. */
  path: string;
  /** Path parameters, in path order, with the input key that fills each. */
  params: { name: string; key: string }[];
  /** The input keys sent as query and as body. */
  query: string[];
  body: string[];
  /** A body type with no modeled fields: the command takes --data <json> instead. */
  freeBody: boolean;
};

export type CommandModel = {
  /** The words after the program name: ['plugin', 'dev'] or ['services', 'list']. */
  words: string[];
  /** The file name in src/commands and src/handlers. */
  file: string;
  /** The function name of the handler and the stem of the args type. */
  symbol: string;
  argsType: string;
  /** The first line of the endpoint's description; the lines after it, if any, are `details` for the help. */
  description: string;
  details: string;
  arguments: InputModel[];
  options: InputModel[];
  call?: CallModel;
};

/** A word that only groups commands, as `services` groups `services list`: the help shows its description. */
export type GroupModel = { words: string[]; description: string };

/** With mode client some command calls an API; a command without a call is one of your own, with a handler. */
export type AppModel = { name: string; dir: string; mode: 'commands' | 'client'; commands: CommandModel[]; groups?: GroupModel[] };

/**
 * The description of each group word of a client: what its list command lists, then its verbs, as `the services of a
 * project: list, get, create`. Without a list command, the verbs alone. A word that is a command itself keeps its own.
 */
export function describeGroups(commands: CommandModel[]): GroupModel[] {
  const groups = new Map<string, CommandModel[]>();
  for (const command of commands) {
    if (command.words.length < 2) continue;
    const key = command.words.slice(0, -1).join(' ');
    groups.set(key, [...(groups.get(key) ?? []), command]);
  }
  const own = new Set(commands.map((command) => command.words.join(' ')));
  // A word with groups below it (the word of a variant: cloud) is described by its package, not by one command of it.
  const nested = new Set([...groups.keys()].flatMap((key) => key.split(' ').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join(' '))));
  for (const key of nested) if (!groups.has(key)) groups.set(key, []);
  return [...groups.entries()]
    .filter(([key]) => !own.has(key))
    .map(([key, members]) => {
      if (nested.has(key)) return { words: key.split(' '), description: '' };
      const verbs = members.map((command) => command.words.at(-1)!);
      const listed = members.find((command) => command.words.at(-1) === 'list')?.description.match(/^list\s+(.+)$/i)?.[1];
      // A group of one command says what that command does.
      const what = listed ?? (members.length === 1 ? members[0]!.description : undefined);
      return { words: key.split(' '), description: what ? `${what}: ${verbs.join(', ')}` : verbs.join(', ') };
    });
}

const words = (text: string): string[] =>
  text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase()
    .split(' ')
    .filter(Boolean);

export const kebab = (text: string): string => words(text).join('-');
export const camel = (text: string): string =>
  words(text)
    .map((word, index) => (index === 0 ? word : word[0]!.toUpperCase() + word.slice(1)))
    .join('') || 'command';
export const pascal = (text: string): string => {
  const value = camel(text);
  return value[0]!.toUpperCase() + value.slice(1);
};

/** The handler and the type of its input: a command can start with a digit or be called like a word of the language. */
const nameHandler = (text: string): { symbol: string; argsType: string } => ({ symbol: TYPESCRIPT.functionName(camel(text)), argsType: TYPESCRIPT.className(`${pascal(text)}Args`) });

const KINDS: Record<string, ValueKind> = { STRING: 'string', INTEGER: 'number', DOUBLE: 'number', FLOAT: 'number', NUMBER: 'number', BOOLEAN: 'boolean' };

// Fields keep the order they were modeled in; the id breaks ties, so the output never depends on object key order.
const fieldsOf = (spec: Spec, dataTypeId: string | undefined): Field[] =>
  dataTypeId
    ? Object.values(spec.fields ?? {})
        .filter((field) => field.parentDataTypeId === dataTypeId)
        .sort((left, right) => String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? '')) || String(left.id ?? left.name).localeCompare(String(right.id ?? right.name)))
    : [];

// The modeling convention of a command line: a description `--name: text` makes the field an option, any other a positional
// argument. `--name <word>: text` also names what the value is: `--spec <file>: the specification` shows `--spec <file>`.
const OPTION_NOTE = /^--[a-z0-9-]+(?:\s+<([a-z0-9-]+)>)?:\s*/i;

// Project, service and database are one word on every command, as in a path: serviceId is --service, serviceIds --services.
const ENTITY_FLAGS: Record<string, string> = { projectId: 'project', serviceId: 'service', serviceIds: 'services', databaseId: 'database', databaseIds: 'databases' };

function toInput(field: Field, inQuery = false): InputModel & { positional: boolean } {
  const description = (field.description ?? '').trim();
  const placeholder = OPTION_NOTE.exec(description)?.[1];
  return {
    key: field.name,
    // A query names what it filters by as a path does (entityId is --entity), so a command and its list say it alike.
    flag: ENTITY_FLAGS[field.name] ?? kebab(inQuery ? paramKey(field.name) : field.name),
    description: description.replace(OPTION_NOTE, ''),
    kind: field.enumId ? 'string' : (KINDS[field.dataTypeId] ?? 'json'),
    array: field.isArray === true,
    required: field.isRequired === true,
    ...(placeholder ? { placeholder } : {}),
    positional: description !== '' && !OPTION_NOTE.test(description),
  };
}

/**
 * Splits inputs into positional arguments and options so that commander accepts them: required arguments before
 * optional ones, at most one list and only at the end, never a boolean. Whatever does not fit becomes an option.
 */
function placeInputs(inputs: (InputModel & { positional: boolean })[]): { arguments: InputModel[]; options: InputModel[] } {
  const strip = (input: InputModel & { positional: boolean }): InputModel => {
    const { positional, ...rest } = input;
    void positional;
    return rest;
  };
  const candidates = inputs.filter((input) => input.positional && input.kind !== 'boolean');
  const ordered = [...candidates.filter((input) => input.required), ...candidates.filter((input) => !input.required)];
  const placed: InputModel[] = [];
  for (const input of ordered) {
    const last = placed.at(-1);
    if (last?.array) break;
    if (last && !last.required && input.required) break;
    placed.push(strip(input));
  }
  const keys = new Set(placed.map((input) => input.key));
  return { arguments: placed, options: inputs.filter((input) => !keys.has(input.key)).map(strip) };
}

const endpointsOf = (spec: Spec, serviceIds: string[]): Endpoint[] =>
  Object.values(spec.endpoints ?? {})
    .filter((endpoint) => serviceIds.includes(endpoint.serviceId))
    .sort((left, right) => left.path.localeCompare(right.path) || left.method.localeCompare(right.method) || String(left.id ?? left.name).localeCompare(String(right.id ?? right.name)));

const staticSegments = (path: string): string[] => path.split('/').filter((segment) => segment !== '' && !segment.startsWith(':'));

/** A command of a command line service: its endpoint's path are the words, its body and query fields the inputs. */
export function buildOwnCommand(spec: Spec, endpoint: Endpoint): CommandModel {
  const segments = staticSegments(endpoint.path).map(kebab);
  const commandWords = segments.length > 0 ? segments : [kebab(endpoint.name)];
  const inputs = [...fieldsOf(spec, endpoint.bodyDatatypeId), ...fieldsOf(spec, endpoint.queryParamDatatypeId)].map((field) => toInput(field));
  return {
    words: commandWords,
    file: commandWords.join('-'),
    ...nameHandler(commandWords.join(' ')),
    ...describe(endpoint),
    ...placeInputs(inputs),
  };
}

/** The summary line of an endpoint's description, and the rest of it for the help. */
const describe = (endpoint: Endpoint): { description: string; details: string } => {
  const [first = '', ...rest] = (endpoint.description || endpoint.name).split('\n');
  return { description: first.trim(), details: rest.join('\n').trim() };
};

const singular = (word: string): string =>
  word.endsWith('ies') ? `${word.slice(0, -3)}y` : /(ss|x|ch|sh)es$/.test(word) ? word.slice(0, -2) : word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word;
const plural = (word: string): string => (word.endsWith('s') ? word : word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`);

// A path parameter as an input: projectId is --project, a trailing :id is the positional <id>.
const paramKey = (name: string): string => (name === 'id' ? 'id' : name.replace(/Id$/, '') || name);

/**
 * A path parameter for people when the model does not describe it: projectId is the id of the project, a trailing :id
 * the id of what the command is about, ownerUserId the id of the owner user; any other is its words.
 */
export function describeParam(name: string, item: string): string {
  if (name === 'id') return `id of the ${words(item).join(' ')}`;
  if (/Id$/.test(name) && name !== 'Id') return `id of the ${words(name.slice(0, -2)).join(' ')}`;
  return words(name).join(' ');
}

// What an endpoint's name says, as the verb of a command: findProjects lists, addX creates.
const SYNONYMS: Record<string, string> = { find: 'list', list: 'list', add: 'create', create: 'create', remove: 'delete', delete: 'delete', patch: 'update', update: 'update', get: 'get', replace: 'replace' };
const BY_METHOD: Record<string, string> = { GET: 'get', POST: 'create', PATCH: 'update', PUT: 'replace', DELETE: 'delete' };

/**
 * A command that calls one REST endpoint, as `<noun> <verb>`. The noun is the last static segment of the path, or the
 * service's own resource for its root. A last segment after an item of a noun the endpoint's name mentions is an action
 * on it (`services/:id/can-delete` of canDeleteService is `services can-delete <id>`). The verb comes from the name.
 */
export function buildClientCommand(spec: Spec, endpoint: Endpoint, serviceName: string, baseUrl: string): CommandModel {
  const segments = endpoint.path.split('/').filter(Boolean);
  const statics = segments.map((segment, index) => ({ segment, index })).filter((entry) => !entry.segment.startsWith(':'));
  const nameWords = words(endpoint.name);
  // A name mentions a segment when it holds each of its words, in the singular or the plural.
  const mentions = (segment: string): boolean => words(singular(segment)).every((word) => nameWords.includes(word) || nameWords.includes(plural(word)));
  let nounEntry = statics.at(-1);
  let action: string | undefined;
  // The static before the last one and the statics right before it, with no parameter between: the earliest of them the
  // name mentions is the noun, the statics after it the action: `access-control/entries/bulk` of replaceAccessControl is
  // `access-control replace`, `services/:id/can-delete` of canDeleteService `services can-delete`.
  const previous = statics.at(-2);
  const run = previous ? [previous] : [];
  for (let at = statics.length - 3; at >= 0 && statics[at]!.index === run[0]!.index - 1; at -= 1) run.unshift(statics[at]!);
  const earliest = run.find((entry) => mentions(entry.segment));
  if (nounEntry && earliest) {
    action = statics.filter((entry) => entry.index > earliest.index).map((entry) => entry.segment).join('-');
    nounEntry = earliest;
  }
  const stem = serviceName.replace(/-service$/, '');
  const noun = kebab(nounEntry?.segment ?? plural(stem));
  const params = segments.flatMap((segment, index) => (segment.startsWith(':') ? [{ name: segment.slice(1), index }] : []));
  // Parameters up to the noun scope it (options); those after it name the item (positional arguments). At the root of a
  // service without a segment of its own, the last parameter is the item.
  const nounIndex = nounEntry?.index ?? (params.length > 0 ? params.at(-1)!.index - 1 : -1);
  const scopeParams = params.filter((param) => param.index <= nounIndex).map((param) => param.name);
  const itemParams = params.filter((param) => param.index > nounIndex).map((param) => param.name);
  const isRoute = action === undefined && (itemParams.length <= 1);

  const skip = new Set([...words(noun), ...words(singular(noun)), ...words(stem), ...words(plural(stem)), ...params.flatMap((param) => words(param.name))]);
  const named = nameWords.filter((word) => !skip.has(word));
  const method = endpoint.method.toUpperCase();
  let verb: string | undefined;
  if (action !== undefined) verb = named.length > 0 ? named.join('-') : kebab(action);
  else if (named.length > 0) verb = named.length === 1 && SYNONYMS[named[0]!] ? SYNONYMS[named[0]!] : named.join('-');
  else if (isRoute && noun.endsWith('s')) verb = itemParams.length === 0 && method === 'GET' ? 'list' : BY_METHOD[method];
  const commandWords = verb === undefined || verb === noun ? [noun] : [noun, verb];

  const modeled = new Map(fieldsOf(spec, endpoint.pathParamDatatypeId).map((field) => [field.name, (field.description ?? '').replace(OPTION_NOTE, '').trim()]));
  const paramInput = (name: string, positional: boolean): InputModel & { positional: boolean } => ({
    key: paramKey(name),
    flag: kebab(paramKey(name)),
    description: modeled.get(name) || describeParam(name, singular(noun)),
    kind: 'string',
    array: false,
    required: true,
    positional,
  });
  const body = fieldsOf(spec, endpoint.bodyDatatypeId).map((field) => toInput(field)).map((input) => ({ ...input, positional: false }));
  const query = fieldsOf(spec, endpoint.queryParamDatatypeId).map((field) => toInput(field, true)).map((input) => ({ ...input, positional: false, required: false }));
  const freeBody = body.length === 0 && ['POST', 'PUT', 'PATCH'].includes(method);
  const data: (InputModel & { positional: boolean })[] = freeBody ? [{ key: 'data', flag: 'data', description: 'The request body as JSON, or @file with it.', kind: 'json', array: false, required: false, positional: false }] : [];
  const inputs = [...scopeParams.map((name) => paramInput(name, false)), ...itemParams.map((name) => paramInput(name, true)), ...body, ...query, ...data];
  // Two inputs with one key would overwrite each other; the path parameter wins.
  const byKey = inputs.filter((input, index) => inputs.findIndex((other) => other.key === input.key) === index);
  // A short entity word an earlier input already holds (path :service and body serviceId) falls back to the field name.
  const unique = byKey.map((input, index) => (byKey.slice(0, index).some((other) => other.flag === input.flag) ? { ...input, flag: kebab(input.key) } : input));
  return {
    words: commandWords,
    file: commandWords.join('-'),
    ...nameHandler(commandWords.join(' ')),
    ...describe(endpoint),
    ...placeInputs(unique),
    call: {
      method,
      path: `${baseUrl.replace(/\/$/, '')}${endpoint.path === '/' ? '' : endpoint.path}` || '/',
      params: params.map((param) => ({ name: param.name, key: paramKey(param.name) })),
      query: query.map((input) => input.key),
      body: body.map((input) => input.key),
      freeBody,
    },
  };
}

/** Two commands with the same words: the later ones get the words of their endpoint's name instead. */
function dedupe(commands: { command: CommandModel; endpoint: Endpoint }[]): CommandModel[] {
  const seen = new Set<string>();
  return commands.map(({ command, endpoint }) => {
    if (!seen.has(command.file)) {
      seen.add(command.file);
      return command;
    }
    const fallback = [command.words[0]!, kebab(endpoint.name)];
    let file = fallback.join('-');
    for (let index = 2; seen.has(file); index += 1) file = `${fallback.join('-')}-${index}`;
    seen.add(file);
    return { ...command, words: file === fallback.join('-') ? fallback : [...fallback.slice(0, -1), file.slice(fallback[0]!.length + 1)], file, ...nameHandler(file) };
  });
}

export type AppGroup = { name: string; serviceIds: string[] };

/** A copy of a client's app under another name, its commands under one more word: `name=group:word`. */
export type Variant = { name: string; group: string; word: string };

export function parseVariants(entries: string[]): Variant[] {
  return entries.flatMap((entry) => {
    const match = /^\s*([^=\s]+)\s*=\s*([^:\s]+)\s*:\s*(\S+)\s*$/.exec(entry);
    return match ? [{ name: kebab(match[1]!), group: kebab(match[2]!), word: kebab(match[3]!) }] : [];
  });
}

/** The commands of an app under one more word in front: their files and symbols follow. */
function lead(commands: CommandModel[], word: string): CommandModel[] {
  return commands.map((command) => {
    return { ...command, words: [word, ...command.words], file: `${word}-${command.file}`, ...nameHandler(`${word} ${command.words.join(' ')}`) };
  });
}

/**
 * The endpoints whose command has other words than its path gives (`duplicateProject=projects duplicate`), by their
 * name, or `service:name` when two services share it.
 */
export function parseWords(entries: string[]): Record<string, string[]> {
  const words: Record<string, string[]> = {};
  for (const entry of entries) {
    // Everything before the first = is the endpoint, everything after it the words; an entry without = is skipped.
    const match = /^([^=]+)=(.+)$/.exec(entry.trim());
    if (match) words[match[1]!.trim()] = match[2]!.trim().split(/\s+/);
  }
  return words;
}

/**
 * The endpoints a client calls: those the functions of its services are connected with. An endpoint of another app in
 * scope is a command line itself, not a REST route. A connection from an endpoint is a call in its handler, no command.
 */
function findCalled(spec: Spec, serviceIds: string[], scope: string[]): Endpoint[] {
  const functions = new Set(Object.entries(spec.functions ?? {}).flatMap(([id, entry]) => (serviceIds.includes(entry.serviceId) ? [id] : [])));
  const targets = new Set(Object.values(spec.connections ?? {}).flatMap(({ from, to }) => (from.type === 'function' && functions.has(from.id) && to.type === 'endpoint' ? [to.id] : [])));
  const called = new Map<string, Endpoint[]>();
  for (const [id, service] of Object.entries(spec.services ?? {})) {
    if (scope.includes(id)) continue;
    const endpoints = endpointsOf(spec, [id]).filter((endpoint) => targets.has(endpoint.id ?? ''));
    if (endpoints.length > 0) called.set(service.name, endpoints);
  }
  // The service most commands go to leads the help, and its commands keep their words when two would share them.
  return [...called].sort(([left, some], [right, others]) => others.length - some.length || left.localeCompare(right)).flatMap(([, endpoints]) => endpoints);
}

/** A command under other words: its file, symbol and args type follow the words. */
function reword(command: CommandModel, words: string[]): CommandModel {
  return { ...command, words, file: words.join('-'), ...nameHandler(words.join(' ')) };
}

/** The options that take their value from the environment too: `project=SHOP_PROJECT`, by the flag. */
export function parseContext(entries: string[]): Record<string, string> {
  return Object.fromEntries(entries.map((entry) => entry.split('=').map((part) => part.trim())).filter((parts) => parts.length === 2 && parts.every(Boolean)));
}

const withContext = (command: CommandModel, context: Record<string, string>): CommandModel => ({
  ...command,
  options: command.options.map((input) => (context[input.flag] && input.kind === 'string' && !input.array ? { ...input, env: context[input.flag]! } : input)),
});

/** The own commands of an app and its calls are one app; a command of your own replaces a call of the same words. */
function joinByName(apps: AppModel[]): AppModel[] {
  return apps.flatMap((app) => {
    const twin = apps.find((other) => other !== app && other.name === app.name);
    if (!twin) return [app];
    if (app.mode === 'commands') return [];
    const own = new Set(twin.commands.map((command) => command.file));
    const commands = [...twin.commands, ...app.commands.filter((command) => !own.has(command.file))];
    return [{ ...app, commands, groups: describeGroups(commands) }];
  });
}

/**
 * The apps of one run: each command line service in scope with its own endpoints and the calls of its functions, then
 * the variants. A group of services in scope is one app named after the group with the commands of all its services.
 */
export function buildApps(spec: Spec, scope: string[], variants: Variant[] = [], groups: AppGroup[] = [], renamed: Record<string, string[]> = {}, context: Record<string, string> = {}): AppModel[] {
  const services = spec.services ?? {};
  const byName = (left: string, right: string): number => (services[left]?.name ?? '').localeCompare(services[right]?.name ?? '');
  const inScope = [...scope].filter((id) => services[id]).sort(byName);
  const grouped = new Set<string>();
  const units: { name: string; ids: string[] }[] = [];
  for (const group of groups) {
    const ids = group.serviceIds.filter((id) => inScope.includes(id) && !grouped.has(id)).sort(byName);
    if (ids.length === 0) continue;
    ids.forEach((id) => grouped.add(id));
    units.push({ name: kebab(group.name), ids });
  }
  for (const id of inScope) if (!grouped.has(id)) units.push({ name: kebab(services[id]!.name), ids: [id] });
  const apps: AppModel[] = [];
  for (const unit of units.sort((left, right) => left.name.localeCompare(right.name))) {
    const endpoints = endpointsOf(spec, unit.ids);
    apps.push({ name: unit.name, dir: `services/${unit.name}`, mode: 'commands', commands: dedupe(endpoints.map((endpoint) => ({ endpoint, command: buildOwnCommand(spec, endpoint) }))) });
  }
  for (const { name, ids } of units) {
    const called = findCalled(spec, ids, inScope);
    if (called.length === 0) continue;
    const commands = dedupe(
      called.map((endpoint) => {
        const service = services[endpoint.serviceId]!;
        const command = buildClientCommand(spec, endpoint, service.name, service.baseUrl ?? `/${service.name}`);
        const words = renamed[`${service.name}:${endpoint.name}`] ?? renamed[endpoint.name];
        return { endpoint, command: words ? reword(command, words) : command };
      }),
    );
    apps.push({ name, dir: `services/${name}`, mode: 'client', commands, groups: describeGroups(commands) });
  }
  // A variant is a client of the same services, told apart by its word.
  const clientApps = apps.filter((app) => app.mode === 'client');
  // A variant named as its own client puts that client under the word (cli-edit-local=cli-edit-local:local gives
  // `local services list`); the other variants still lead the commands as the client has them.
  const sorted = [...variants].sort((left, right) => left.name.localeCompare(right.name));
  for (const variant of sorted.filter((entry) => entry.name !== entry.group)) {
    const base = clientApps.find((app) => app.name === variant.group);
    if (base && !apps.some((app) => app.name === variant.name)) {
      const commands = lead(base.commands, variant.word);
      apps.push({ name: variant.name, dir: `services/${variant.name}`, mode: 'client', commands, groups: describeGroups(commands) });
    }
  }
  for (const variant of sorted.filter((entry) => entry.name === entry.group)) {
    const base = clientApps.find((app) => app.name === variant.group);
    if (!base) continue;
    base.commands = lead(base.commands, variant.word);
    base.groups = describeGroups(base.commands);
  }
  return joinByName(apps).map((app) => ({ ...app, commands: app.commands.map((command) => withContext(command, context)) }));
}
