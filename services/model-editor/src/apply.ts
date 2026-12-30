import { readFileSync } from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { CliError } from '../../../packages/core/src/errors';
import { expandField, joinPair, namedTables, withoutRefs } from '../../../packages/cli-kit/src/short-forms';
import { expandResources } from '../../../packages/cli-kit/src/resource-forms';
import { applyConnections, applyDisconnects, listGroups, mapFlows } from './apply-connections.js';
import { ADDS_INDEXES, LINE_KEYS, NAME_IS_MADE, quoteWord, readConnect, readDelete, readLineEntry, readThing, type DeleteLine, type Lines } from './lines.js';
import { buildPartSchema } from './schema.js';
import type { ApiRequest } from './transport.js';

// `genara model apply shop.yaml`: the model of a file, entry by entry. An entry is found by its name: there it is
// changed, else created. Names work wherever an id is asked for (the transport looks them up), and a field may be
// written in short (`tags:STRING[]?`). One process for the whole file, instead of a command per entry.

/** The resources a file may hold, in the order they are applied: what is referred to before what refers to it. */
export const APPLY_ORDER = ['services', 'workloads', 'actors', 'enums', 'rule-sets', 'variables', 'data-types', 'databases', 'tables', 'collections', 'events', 'external-tools', 'endpoints', 'functions', 'cron-jobs', 'flows', 'connections'] as const;

/** Resources that belong to a service: their entries name it under `service`. */
const OF_A_SERVICE = new Set(['endpoints', 'functions']);

/** Resources whose route is the service's own: the others take the service in the body. */
const UNDER_A_SERVICE = new Set(['endpoints']);

/** Resources that belong to a database: their entries name it under `database`. */
const OF_A_DATABASE = new Set(['tables', 'collections']);

/** What may be written below the entry it belongs to instead of at the top, and the key that names that entry. */
const NESTED: Record<string, { owner: string; resources: string[] }> = {
  services: { owner: 'service', resources: ['endpoints', 'functions', 'resources'] },
  databases: { owner: 'database', resources: ['tables', 'collections'] },
};

/** The keys an entry takes besides those of the specification: the short forms and what the create command adds. */
const MORE_KEYS: Record<string, string[]> = {
  services: ['callers', 'flow'],
  workloads: ['services'],
  actors: ['role'],
  enums: ['values'],
  variables: ['key', 'services', 'overrides'],
  'data-types': ['fields', 'baseTypeIds', 'declaration'],
  databases: ['services'],
  tables: [ADDS_INDEXES],
  endpoints: [NAME_IS_MADE, 'service', 'callers', 'flow', 'body', 'params', 'query', 'headers', 'form', 'response', 'responses', 'responseBody', 'responseDataTypes'],
  functions: ['service', 'callers', 'flow', 'input', 'output'],
  connections: ['name', 'flow'],
};

// Set by the server, so no key to suggest.
const SERVER_KEYS = new Set(['id', 'projectId', 'createdAt', 'updatedAt', NAME_IS_MADE, ADDS_INDEXES]);

export type ModelFile = Record<string, Record<string, unknown>[]>;

/** `removed` names the indexes and references a table had and the file no longer lists. */
export type ApplyChange = { action: 'create' | 'update' | 'connect' | 'disconnect' | 'delete' | 'unchanged'; resource: string; name: string; removed?: string[] };

export type Send = (request: ApiRequest) => Promise<unknown>;

const kebab = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/_/g, '-').toLowerCase();

// A list type without quotes after `: `, `, `, `[` or `{` and before the end of the value: 200 Book[], tags:STRING[]?. Quoted text and [a, b] do not match.
const BARE_LIST_TYPE = /([:,[{]\s+|[[{])((?:\d{3}\s+)?[A-Za-z_][\w$?-]*(?::[A-Za-z_][\w$-]*)?\[\]\??)(?=\s*(?:[,}\]]|$))/gm;

/** YAML as people write it: inside {…} and […] the brackets of a list type need quotes, which are added when the file does not read without. */
function parseModelText(file: string, text: string): unknown {
  try {
    return parseYaml(text);
  } catch (error) {
    try {
      return parseYaml(text.replace(BARE_LIST_TYPE, "$1'$2'"));
    } catch {
      const at = (error as { linePos?: { line: number }[] }).linePos?.[0]?.line;
      const line = at === undefined ? undefined : text.split('\n')[at - 1]?.trim();
      const reason = error instanceof Error ? error.message.split('\n')[0]!.replace(/:$/, '') : String(error);
      throw new CliError('usage', `${file} is no readable YAML or JSON: ${reason}${line ? `\n  ${line}` : ''}`, "Put a value that holds [ ] { } : # or , in quotes: response: '200 Book[]', 'code:STRING pattern=^\\d{4}$'.");
    }
  }
}

/** The file with the tables of a database and the endpoints of a service at the top, each naming whom it belongs to. */
function liftNested(file: string, value: Record<string, unknown>): Record<string, unknown> {
  const top = { ...value };
  const lift = (resource: string, entries: unknown[]): void => {
    const key = Object.keys(top).find((each) => kebab(each) === resource) ?? resource;
    const own = top[key] ?? [];
    if (Array.isArray(own)) top[key] = [...own, ...entries];
  };
  for (const [key, given] of Object.entries(value)) {
    const nested = NESTED[kebab(key)];
    if (!nested || !Array.isArray(given)) continue;
    top[key] = given.map((entry: unknown) => {
      if (entry === null || typeof entry !== 'object') return entry;
      const rest = { ...entry } as Record<string, unknown>;
      for (const [inner, children] of Object.entries(entry)) {
        if (!nested.resources.includes(kebab(inner))) continue;
        if (children !== null && !Array.isArray(children)) throw new CliError('usage', `${file}: ${inner} of ${String(rest.name)} must be a list of entries`, `Write each as a list item: ${inner}:\n  - name: …`);
        delete rest[inner];
        lift(kebab(inner), (children ?? []).map((child: unknown) => (child !== null && typeof child === 'object' ? { [nested.owner]: rest.name, ...child } : child)));
      }
      return rest;
    });
  }
  return top;
}

/** A key nothing reads would be dropped without a word: the entry is refused with the keys it takes. */
function checkKeys(file: string, resource: string, entry: Record<string, unknown>): void {
  const known = [...Object.keys((buildPartSchema(resource).properties as object | undefined) ?? {}), ...(MORE_KEYS[resource] ?? [])];
  const unknown = Object.keys(entry).filter((key) => !known.includes(key));
  if (unknown.length === 0) return;
  const keys = known.filter((key) => !SERVER_KEYS.has(key)).map((key) => (key === 'databaseId' ? 'database' : key));
  throw new CliError('usage', `${file}: ${resource} ${String(entry.name)}: unknown key ${unknown.join(', ')}`, `The keys of ${resource}: ${[...new Set(keys)].join(', ')}.`);
}

/** The model of a YAML or JSON file (YAML reads JSON too), its keys in the spelling of the commands: data-types, dataTypes. */
export function readModelFile(file: string, text = readFileSync(file, 'utf8')): ModelFile {
  const value = parseModelText(file, text);
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new CliError('usage', `${file} holds no model`, 'Write the resources as keys, each with a list of entries: services:, data-types:, endpoints: …');
  const { rest, lines } = takeLines(file, value as Record<string, unknown>);
  return buildModel(file, rest, lines);
}

/** The model of lines alone, as `genara model add`, connect and delete give them. */
export const readLines = (lines: Lines): ModelFile => buildModel('', {}, lines);

/** The lines of a file (add, connect, disconnect, delete) apart from its other keys. */
function takeLines(file: string, value: Record<string, unknown>): { rest: Record<string, unknown>; lines: Lines } {
  const lines: Lines = {};
  const rest = { ...value };
  for (const key of LINE_KEYS) {
    if (!(key in rest)) continue;
    const given = rest[key] ?? [];
    delete rest[key];
    lines[key] = (Array.isArray(given) ? given : [given]).map((entry) => atLine(file, `${key} ${JSON.stringify(entry)}`, () => readLineEntry(entry)));
  }
  return { rest, lines };
}

/** Runs a read and says in its refusal which line of which file it is about. */
function atLine<T>(file: string, about: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    throw file === '' ? error : prefixed(error, `${file}: ${about}`);
  }
}

/** The lines as the entries of a file: what is added goes to the entries of its kind. */
function mergeLines(file: string, value: Record<string, unknown>, lines: Lines): Record<string, unknown> {
  const next = { ...value };
  const push = (resource: string, entry: Record<string, unknown>): void => {
    const key = Object.keys(next).find((each) => kebab(each) === resource) ?? resource;
    next[key] = [...((next[key] as unknown[] | null | undefined) ?? []), entry];
  };
  for (const words of lines.add ?? []) {
    const { resource, entry } = atLine(file, `add ${words.map(quoteWord).join(' ')}`, () => readThing(words));
    push(resource, entry);
  }
  for (const words of lines.connect ?? []) push('connections', atLine(file, `connect ${words.join(' ')}`, () => readConnect(words)));
  return next;
}

/** The model with the indexes of the lines without columns: in the table the file or one of its resources makes, else alone for a stored one. */
function mergeIndexes(model: Record<string, unknown>, added: Record<string, unknown>[]): Record<string, unknown> {
  if (added.length === 0) return model;
  const key = Object.keys(model).find((each) => kebab(each) === 'tables') ?? 'tables';
  const tables = [...((model[key] as Record<string, unknown>[] | null | undefined) ?? [])];
  for (const entry of added) {
    const at = tables.findIndex((table) => table?.name === entry.name);
    if (at === -1) tables.push(entry);
    else tables[at] = { ...tables[at], indexes: [...((tables[at]!.indexes as unknown[] | undefined) ?? []), ...(entry.indexes as unknown[])] };
  }
  return { ...model, [key]: tables };
}

/** The entries of a file with its resources written out; the lines that only add indexes come last, so that they find their table. */
function expandAll(file: string, value: Record<string, unknown>): Record<string, unknown> {
  const isAdding = (entry: unknown): entry is Record<string, unknown> => (entry as Record<string, unknown> | null)?.[ADDS_INDEXES] === true;
  const key = Object.keys(value).find((each) => kebab(each) === 'tables');
  const tables = key && Array.isArray(value[key]) ? (value[key] as unknown[]) : [];
  const rest = key && tables.length > 0 ? { ...value, [key]: tables.filter((entry) => !isAdding(entry)) } : value;
  return mergeIndexes(expandResources(file, rest), tables.filter(isAdding));
}

function buildModel(file: string, value: Record<string, unknown>, lines: Lines): ModelFile {
  const model: ModelFile = {};
  if (lines.disconnect?.length) model.disconnect = lines.disconnect.map((words) => atLine(file, `disconnect ${words.join(' ')}`, () => readConnect(words))).map((entry) => ({ ...entry, name: `${entry.from} to ${entry.to}` }));
  if (lines.delete?.length) model.delete = lines.delete.map((words) => atLine(file, `delete ${words.join(' ')}`, () => readDelete(words)));
  for (const [key, given] of Object.entries(expandAll(file, liftNested(file, mergeLines(file, value, lines))))) {
    // A key with nothing below it is an empty list.
    const entries: unknown = given ?? [];
    const resource = kebab(key);
    if (!(APPLY_ORDER as readonly string[]).includes(resource)) throw new CliError('usage', `${file}: ${key} is no resource of the model`, `The keys: ${LINE_KEYS.join(', ')}, which hold lines (\`genara model\` shows them), or resources, ${APPLY_ORDER.join(', ')}.`);
    if (Array.isArray(entries) && resource === 'connections') {
      model[resource] = entries.map((entry, index) => readConnection(file, entry, index));
      continue;
    }
    if (!Array.isArray(entries)) throw new CliError('usage', `${file}: ${key} must be a list of entries`, `Write each as a list item: ${key}:\n  - name: …`);
    const names = entries.map((entry) => `${String((entry as { service?: unknown } | null)?.service ?? '')} ${String((entry as { name?: unknown } | null)?.name)}`);
    const twice = entries.find((_entry, index) => names.indexOf(names[index]!) !== index) as { name?: unknown } | undefined;
    if (twice?.name !== undefined) throw new CliError('usage', `${file}: two entries of ${key} are named ${String(twice.name)}`, 'An entry is found by its name, so the second would overwrite the first: give each its own.');
    model[resource] = entries.map((entry, index) => {
      if (entry === null || typeof entry !== 'object' || typeof (entry as { name?: unknown }).name !== 'string') throw new CliError('usage', `${file}: entry ${index + 1} of ${key} has no name`, 'Every entry is found by its name: give it one.');
      const owned = readOwners(resource, entry as Record<string, unknown>);
      checkKeys(file, resource, owned);
      return expandFields(joinPairs(owned));
    });
  }
  return model;
}

/** A connection has no name of its own: its two ends say which one it is. */
function readConnection(file: string, given: unknown, index: number): Record<string, unknown> {
  const entry = (given ?? {}) as Record<string, unknown>;
  if (typeof entry.from !== 'string' || typeof entry.to !== 'string') throw new CliError('usage', `${file}: entry ${index + 1} of connections has no from and to`, "Write what calls and what it calls: {from: 'POST /orders', to: stripe, flow: checkout}.");
  const named = { ...entry, name: `${entry.from} to ${entry.to}` };
  checkKeys(file, 'connections', named);
  return named;
}

// `service: orders` and `database: shop` as people write them; the API's names stay valid.
function readOwners(resource: string, entry: Record<string, unknown>): Record<string, unknown> {
  if (OF_A_SERVICE.has(resource) && entry.service === undefined && entry.serviceId !== undefined) {
    const { serviceId, ...rest } = entry;
    return { ...rest, service: serviceId };
  }
  if (OF_A_DATABASE.has(resource) && entry.database !== undefined) {
    const { database, ...rest } = entry;
    return { ...rest, databaseId: database };
  }
  // The specification keeps the style of a plugin in two keys, the API takes them as one.
  if (resource === 'data-types' && entry.declarationStylePlugin !== undefined) {
    const { declarationStyle, declarationStylePlugin, ...rest } = entry;
    return { declaration: { kind: 'plugin', style: declarationStyle ?? String(declarationStylePlugin).split('/').at(-1), pluginId: declarationStylePlugin }, ...rest };
  }
  return entry;
}

function joinPairs(entry: Record<string, unknown>): Record<string, unknown> {
  const lines = ['fields', 'columns'].filter((key) => Array.isArray(entry[key])).map((key) => [key, (entry[key] as unknown[]).map(joinPair)]);
  return { ...entry, ...Object.fromEntries(lines) };
}

function expandFields(entry: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(entry.fields)) return entry;
  try {
    return { ...entry, fields: entry.fields.map(expandField) };
  } catch (error) {
    throw prefixed(error, String(entry.name));
  }
}

/** The error with what it is about in front, before the API's path and fields. */
function prefixed(error: unknown, about: string): unknown {
  return error instanceof CliError ? new CliError(error.code, `${about}: ${error.message}`, error.hint, { status: error.status, retryAfterMs: error.retryAfterMs }) : error;
}

type Row = {
  id: string; name?: string; key?: string; method?: string; path?: string; serviceId?: string;
  columns?: { id: string; name: string }[]; indexes?: { unique?: boolean; columns: { columnId: string }[] }[]; foreignKeys?: { columnIds: string[] }[];
};

const rowsOf = (answer: unknown): Row[] => {
  const rows = Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? []);
  return (Array.isArray(rows) ? rows : []).filter((row): row is Row => typeof (row as Row)?.id === 'string').map((row): Row => (row.name === undefined && row.key !== undefined ? { ...row, name: row.key } : row));
};

/** What a list shows of an entry's content. Without it, an entry that looks the same may still have changed. */
const CONTENT: Record<string, string> = { services: 'baseUrl', enums: 'members', 'data-types': 'fields', databases: 'access', tables: 'columns', endpoints: 'responseDataTypes', functions: 'description', events: 'payloadDataTypeId', 'cron-jobs': 'schedule', actors: 'identity', 'external-tools': 'name', variables: 'kind' };

// Set anew by every write, also in the parts of an entry; tables is how many a database holds.
const NO_CONTENT = new Set(['id', 'createdAt', 'updatedAt', 'tables']);

/** The content of a listed entry as text, to compare it before and after; undefined when the list does not show it. */
function readContent(resource: string, row: Row | undefined): string | undefined {
  const key = CONTENT[resource];
  if (key === undefined || row === undefined || !(key in row)) return undefined;
  return JSON.stringify(row, (name, value: unknown) => (NO_CONTENT.has(name) ? undefined : value));
}

/** The indexes and references of a listed table in words, by the names of their columns. */
function nameTableParts({ columns = [], indexes = [], foreignKeys = [] }: Row): string[] {
  const names = (ids: string[]): string => ids.map((id) => columns.find((column) => column.id === id)?.name ?? id).join(', ');
  return [
    ...indexes.map((index) => `${index.unique ? 'unique index' : 'index'} on ${names(index.columns.map((column) => column.columnId))}`),
    ...foreignKeys.map((key) => `reference of ${names(key.columnIds)}`),
  ];
}

/** The entry as the API takes it: without what becomes a connection, and with the ids under the API's keys. */
function buildBody(resource: string, entry: Record<string, unknown>): Record<string, unknown> {
  const { service, services, callers: _callers, flow: _flow, input, output, [NAME_IS_MADE]: _isMade, [ADDS_INDEXES]: _adds, ...body } = entry;
  // A variable is found by its key, which is its name.
  if (resource === 'variables') return { key: body.name, ...Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'name')), ...(services === undefined ? {} : { services }) };
  if (resource === 'workloads') return { ...body, ...(services === undefined ? {} : { serviceIds: services }) };
  if (resource !== 'functions') return body;
  return { ...body, serviceId: service, ...(input === undefined ? {} : { inputDataTypeId: input }), ...(output === undefined ? {} : { outputDataTypeId: output }) };
}

/** The indexes of a stored table and those a line adds; one that is there already is not made twice. */
function addIndexes(entry: Record<string, unknown>, row: Row | undefined): Record<string, unknown> {
  if (!row) throw new CliError('usage', `there is no table ${String(entry.name)}`, `A line without columns adds indexes to a table that is there. To make one, write its columns: table ${String(entry.name)} id:uuid pk name:text.`);
  const columns = row.columns ?? [];
  const added = (entry.indexes as { unique: boolean; columns: string[] }[]).map((index) => ({
    unique: index.unique,
    columns: index.columns.map((name) => {
      const column = columns.find((each) => each.name === name);
      if (!column) throw new CliError('usage', `the table has no column ${name}`, `Its columns: ${columns.map((each) => each.name).join(', ')}.`);
      return { columnId: column.id };
    }),
  }));
  const describe = (index: { unique?: boolean; columns: { columnId: string }[] }): string => `${index.unique === true} ${index.columns.map((column) => column.columnId).join(' ')}`;
  const stored = row.indexes ?? [];
  return { indexes: [...stored, ...added.filter((index) => !stored.some((each) => describe(each) === describe(index)))] };
}

/** What the entries of a file are applied with: the lists of what is there, and the write of one entry. */
type Applying = { existing: (path: string) => Promise<Row[]>; write: (resource: string, base: string, entry: Record<string, unknown>) => Promise<void> };

/**
 * Applies the model to the project: what exists by name is changed (PATCH), the rest created (POST). With plan nothing
 * is written: the changes come back as they would be made. A data type or table that names another new one of the file
 * waits for it; those that name each other are created without the reference first and get it right after. An entry whose
 * content is the same afterwards comes back as unchanged. A table with its columns in the file has the indexes and
 * references of the file and no others. A refused entry does not stop the others: the error at the end
 * names every one. `ids` gets the id of each entry that is changed, made or deleted.
 */
export async function applyModel(model: ModelFile, project: string, send: Send, options: { plan?: boolean; ids?: Map<ApplyChange, string> } = {}): Promise<ApplyChange[]> {
  const projectPath = `/project-service/${encodeURIComponent(project)}`;
  const changes: ApplyChange[] = [];
  const refusals: CliError[] = [];
  // The names of what was refused, and the entries that could not go in because they name one of those.
  const refused = new Set<string>();
  const waiting: string[] = [];
  const lists = new Map<string, Promise<Row[]>>();
  // What is only updated, with the content it had: compared with the list once everything is written.
  const updated: { change: ApplyChange; base: string; id: string; content: string; parts: string[] }[] = [];
  const existing = (path: string): Promise<Row[]> => {
    let rows = lists.get(path);
    if (!rows) lists.set(path, (rows = send({ method: 'GET', path }).then(rowsOf)));
    return rows;
  };
  // An answer the command line cannot explain (no login, no network) ends the run; a refusal waits for the end.
  const attempt = async (about: string, run: () => Promise<void>, entry?: Record<string, unknown>): Promise<void> => {
    try {
      await run();
    } catch (error) {
      const named = prefixed(error, about);
      if (!(named instanceof CliError) || !REFUSED.has(named.code)) throw named;
      if (entry && listWords(entry).some((word) => refused.has(word))) waiting.push(about);
      else refusals.push(named);
      if (entry) refused.add(String(entry.name));
    }
  };
  const write = (resource: string, base: string, entry: Record<string, unknown>, matches: (row: Row) => boolean = () => true): Promise<void> =>
    attempt(`${resource} ${String(entry.name)}`, async () => {
      const rows = await existing(base);
      const isMade = entry[NAME_IS_MADE] === true;
      const byRoute = resource === 'endpoints' ? rows.find((row) => row.path !== undefined && row.path === entry.path && row.method === (entry.method ?? 'GET')) : undefined;
      // A name made from the route says nothing of its own: the endpoint of that route is meant, and keeps the name it has.
      const found = (isMade ? undefined : rows.find((row) => row.name === entry.name && matches(row))) ?? byRoute;
      const name = isMade ? (byRoute?.name ?? pickFreeName(String(entry.name), rows)) : String(entry.name);
      const body: Record<string, unknown> = entry[ADDS_INDEXES] === true ? addIndexes(entry, found) : { ...buildBody(resource, entry), ...(isMade ? { name } : {}) };
      if (found) {
        const whole = resource === 'tables' && Array.isArray(body.columns) ? { indexes: [], foreignKeys: [], ...body } : body;
        if (!options.plan) await send({ method: 'PATCH', path: `${base}/${encodeURIComponent(found.id)}`, body: whole });
      } else {
        const made = options.plan ? null : ((await send({ method: 'POST', path: base, body: resource === 'cron-jobs' ? { timezone: 'UTC', ...body } : body })) as { id?: unknown } | null);
        // What was created is found by the next entry of that name: a data type that gets its fields in a second step.
        rows.push({ id: typeof made?.id === 'string' ? made.id : name, name, ...(resource === 'functions' ? { serviceId: String(entry.service) } : {}), ...(resource === 'endpoints' ? { method: String(entry.method ?? 'GET'), path: String(entry.path) } : {}) });
      }
      const change: ApplyChange = { action: found ? 'update' : 'create', resource, name };
      changes.push(change);
      options.ids?.set(change, found?.id ?? rows.at(-1)!.id);
      const content = readContent(resource, found);
      if (content !== undefined) updated.push({ change, base, id: found!.id, content, parts: nameTableParts(found!) });
    }, entry);
  // The one entry of a resource, for what may leave out whom it belongs to; undefined when there is none or a choice.
  const only = async (resource: 'services' | 'databases'): Promise<string | undefined> => {
    const names = new Set([...(model[resource] ?? []).map((entry) => String(entry.name)), ...(await existing(`${projectPath}/${resource}`)).map((row) => row.name ?? row.id)]);
    return names.size === 1 ? [...names][0] : undefined;
  };

  // The endpoints and functions with the service they belong to.
  const written: Partial<Record<string, Record<string, unknown>[]>> = {};
  for (const resource of APPLY_ORDER) {
    const entries = model[resource];
    if (!entries?.length || resource === 'connections') continue;
    if (resource === 'data-types') {
      await applyInOrder(entries, resource, `${projectPath}/data-types`, { existing, write }, DATA_TYPES);
      continue;
    }
    const owned: Record<string, unknown>[] = [];
    for (const entry of entries) {
      const owner = OF_A_SERVICE.has(resource) ? 'service' : OF_A_DATABASE.has(resource) ? 'databaseId' : undefined;
      if (!owner || entry[owner] !== undefined || entry[ADDS_INDEXES] === true) {
        owned.push(entry);
        continue;
      }
      const name = await only(owner === 'service' ? 'services' : 'databases');
      const word = owner === 'service' ? 'service' : 'database';
      if (name === undefined) {
        const meaning = word === 'service' ? ' A service is one program with a port of its own, for any number of resources.' : '';
        refusals.push(new CliError('usage', `${resource} ${String(entry.name)} names no ${word}`, `Give the ${word} it belongs to: \`${word}: <name>\`. It may be left out when there is exactly one.${meaning}`));
        refused.add(String(entry.name));
      } else owned.push({ ...entry, [owner]: name });
    }
    if (resource === 'tables') {
      await applyInOrder(owned, resource, `${projectPath}/tables`, { existing, write }, TABLES);
      continue;
    }
    if (OF_A_SERVICE.has(resource)) written[resource] = owned;
    for (const entry of owned) {
      const base = UNDER_A_SERVICE.has(resource) ? `${projectPath}/services/${encodeURIComponent(String(entry.service))}/${resource}` : `${projectPath}/${resource}`;
      // A plan does not create the services of the file: theirs is an empty list, not a refusal.
      const planned = options.plan && UNDER_A_SERVICE.has(resource) && changes.some((change) => change.resource === 'services' && change.action === 'create' && change.name === entry.service);
      if (planned && !lists.has(base)) lists.set(base, Promise.resolve([]));
      if (resource !== 'functions') {
        await write(resource, base, entry);
        continue;
      }
      // Functions of every service share one list: the one of this name on the entry's service, named or by id.
      const service = String(entry.service);
      const serviceIds = new Set([service, ...(await existing(`${projectPath}/services`)).filter((row) => row.name === service).map((row) => row.id)]);
      await write(resource, base, entry, (row) => row.serviceId !== undefined && serviceIds.has(row.serviceId));
    }
  }
  // Last: a connection needs both of its ends. What was refused above has none, and is reported already.
  const isThere = (entry: Record<string, unknown>): boolean => !refused.has(String(entry.name));
  const [services, endpoints, functions] = [model.services ?? [], (written.endpoints ?? []).filter(isThere), (written.functions ?? []).filter(isThere)];
  const groups = listGroups({ services, databases: model.databases ?? [], endpoints, functions, connections: model.connections ?? [] });
  // The endpoint a service lacks may be one that was refused.
  const lost = (model.endpoints ?? []).filter((entry) => !isThere(entry)).map((entry) => entry.name);
  const attemptGroup = (about: string, run: () => Promise<void>): Promise<void> => attempt(about, run, { name: about, about, lost: about.startsWith('databases ') ? lost : [] });
  const connecting = { base: projectPath, send, plan: options.plan === true, attempt: attemptGroup, changes };
  await applyConnections(groups, mapFlows(services, endpoints, functions), connecting);
  await applyDisconnects(model.disconnect ?? [], connecting);
  // What is deleted may have been in use until the entries above were changed.
  for (const line of (model.delete ?? []) as DeleteLine[]) {
    await attempt(`delete ${line.kind.word} ${line.name}`, async () => {
      const rows = await listDeleted(line, projectPath, send);
      if (rows.length > 1) throw new CliError('usage', `${rows.length} are named so`, `Name the service too: delete ${line.kind.word} <service> ${line.name}.`);
      if (rows[0] && !options.plan) await deleteWithConnections(rows[0].path, send);
      const change: ApplyChange = { action: rows[0] ? 'delete' : 'unchanged', resource: line.kind.resource, name: line.name };
      changes.push(change);
      if (rows[0]) options.ids?.set(change, rows[0].id);
    });
  }
  if (!options.plan) {
    // Everything is written by now: a list that cannot be read leaves its entries as updated.
    const bases = [...new Set(updated.map(({ base }) => base))];
    const now = new Map(await Promise.all(bases.map(async (base) => [base, await send({ method: 'GET', path: base }).then(rowsOf, () => [])] as const)));
    for (const { change, base, id, content, parts } of updated) {
      const row = now.get(base)!.find((each) => each.id === id);
      if (readContent(change.resource, row) === content) change.action = 'unchanged';
      const left = row && nameTableParts(row);
      const removed = left ? parts.filter((part) => !left.includes(part)) : [];
      if (removed.length > 0) change.removed = removed;
    }
  }
  if (refusals.length === 1 && waiting.length === 0) throw refusals[0];
  if (refusals.length > 0) throw buildRefusals(refusals, waiting, changes.filter((change) => change.action !== 'unchanged').length);
  return changes;
}

/** A name no other endpoint of the list has: `get order`, else `get order 2`. */
function pickFreeName(name: string, rows: Row[]): string {
  const taken = new Set(rows.map((row) => row.name));
  let free = name;
  for (let index = 2; taken.has(free); index += 1) free = `${name} ${index}`;
  return free;
}

type DeleteCheck = { planHash?: string; references?: { type?: string; items?: unknown[] }[] };

/** Deletes a thing with its connections, which mean nothing without it; what else still uses it refuses the delete. */
async function deleteWithConnections(path: string, send: Send): Promise<void> {
  const check = (await send({ method: 'GET', path: `${path}/can-delete` }).catch(() => null)) as DeleteCheck | null;
  const holding = (check?.references ?? []).filter((group) => (group.items ?? []).length > 0);
  const isOnlyConnected = check?.planHash !== undefined && holding.length > 0 && holding.every((group) => group.type === 'connection' || group.type === 'flow');
  await send({ method: 'DELETE', path, query: isOnlyConnected ? { cascade: true, plan: check!.planHash } : {} });
}

/** What a delete names, as the paths it is deleted at. */
async function listDeleted({ kind, name, service }: DeleteLine, project: string, send: Send): Promise<{ id: string; path: string }[]> {
  if (kind.word === 'resource') throw new CliError('usage', 'a resource is stored as its parts', 'Delete those: its endpoints first, then its types <Name>Input, <Name>Update and <Name>, then its table. `genara model show` lists them.');
  const list = async (path: string): Promise<(Row & { path: string; route: string })[]> => rowsOf(await send({ method: 'GET', path })).map((row) => ({ ...row, route: `${row.method} ${row.path}`, path: `${path}/${encodeURIComponent(row.id)}` }));
  if (kind.word !== 'endpoint') return (await list(`${project}/${kind.resource}`)).filter((row) => row.name === name || row.id === name);
  const services = rowsOf(await send({ method: 'GET', path: `${project}/services` })).filter((row) => service === undefined || row.name === service || row.id === service);
  const endpoints = await Promise.all(services.map((row) => list(`${project}/services/${encodeURIComponent(row.id)}/endpoints`)));
  return endpoints.flat().filter((row) => row.name === name || row.route === name || row.id === name);
}

// The refusals a change of the file resolves; the others (no login, no network) concern every entry.
const REFUSED = new Set(['usage', 'not_found', 'conflict']);

const MAX_REFUSALS = 12;

/** Every word of an entry but its own name, for the names it refers to: `200 Book[]` holds Book. */
function listWords({ name: _name, ...entry }: Record<string, unknown>): string[] {
  // Names of the model: letters, digits, _, $ and -.
  return JSON.stringify(entry).match(/[\w$-]+/g) ?? [];
}

function buildRefusals(refusals: CliError[], waiting: string[], applied: number): CliError {
  const lines = refusals.slice(0, MAX_REFUSALS).map((refusal) => `  - ${refusal.message}`);
  const more = refusals.length > MAX_REFUSALS ? [`  - and ${refusals.length - MAX_REFUSALS} more`] : [];
  if (waiting.length > 0) more.push(`  waiting for what was refused above: ${waiting.join(', ')}`);
  const hints = [...new Set(refusals.map((refusal) => refusal.hint).filter((hint): hint is string => !!hint))].slice(0, 3);
  return new CliError('usage', [`${refusals.length === 1 ? '1 entry was' : `${refusals.length} entries were`} refused, ${applied} applied:`, ...lines, ...more].join('\n'), [...hints, 'Correct the file and apply it again: what is there already is only updated.'].join('\n'));
}


/** How the entries of a resource name each other, and an entry without what it names. */
type References = { of: (entry: Record<string, unknown>) => unknown[]; without: (entry: Record<string, unknown>) => Record<string, unknown> };

const DATA_TYPES: References = {
  of: (entry) => [...((entry.fields as { type?: unknown }[] | undefined) ?? []).map((field) => field.type), ...((entry.baseTypeIds as unknown[] | undefined) ?? [])].filter((type) => type !== entry.name),
  without: ({ baseTypeIds: _bases, ...bare }) => ({ ...bare, fields: [] }),
};

// A table that refers to itself needs the second step too: it has no id before it exists.
const TABLES: References = { of: namedTables, without: (entry) => withoutRefs(entry) };

async function applyInOrder(entries: Record<string, unknown>[], resource: string, base: string, { existing, write }: Applying, references: References): Promise<void> {
  const known = new Set((await existing(base)).map((row) => row.name));
  const pending = entries.filter((entry) => !known.has(String(entry.name)));
  const waits = (entry: Record<string, unknown>): boolean => references.of(entry).some((name) => pending.some((other) => other.name === name));
  const later: Record<string, unknown>[] = [];
  // What exists may name what is new, so it is changed once that is there.
  while (pending.length > 0) {
    const index = pending.findIndex((entry) => !waits(entry));
    const entry = pending.splice(index === -1 ? 0 : index, 1)[0]!;
    if (index !== -1) {
      await write(resource, base, entry);
      continue;
    }
    await write(resource, base, references.without(entry));
    later.push(entry);
  }
  for (const entry of [...entries.filter((each) => known.has(String(each.name))), ...later]) await write(resource, base, entry);
}
