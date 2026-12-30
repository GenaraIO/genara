import { CliError } from '../../core/src/errors';
import { joinPair, parseLine, splitRules } from './short-forms';

// `resources:` of a model file: a thing that is stored and served over HTTP, written once. It stands for its table, its
// data types and the endpoints to create, list, get, update and delete it; the API only ever sees those.

type Entry = Record<string, unknown>;

/** The parts of the model a resource stands for, as a file would list them. */
export type ResourceParts = { tables: Entry[]; 'data-types': Entry[]; endpoints: Entry[] };

const RESOURCE_KEYS = ['name', 'path', 'description', 'service', 'database', 'fields', 'unique', 'list', 'without', 'callers', 'flow'];
const ENDPOINTS = ['create', 'list', 'get', 'update', 'delete'];

export const RESOURCE_HINT =
  "A field is written as in a data type, then what it is besides: unique, ref=<table>, on-delete=cascade (set-null, restrict, no-action), default=<value>, from=<old name> (a new name that keeps the rows), filter (the list can be filtered by it), fixed (an update cannot change it), readonly (the service sets it) or computed (in the answer, no column): 'authorId:STRING ref=authors filter', 'state:ArticleState default=draft readonly'.";

const refuse = (message: string, hint = RESOURCE_HINT): CliError => new CliError('usage', message, hint);

// Lower case words with a dash between them: `tax rate`, `TaxRate` and `tax_rate` are tax-rate.
const kebab = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/[\s_]+/g, '-').toLowerCase();
const pascal = (name: string): string => kebab(name).split('-').filter(Boolean).map((word) => word[0]!.toUpperCase() + word.slice(1)).join('');
const snake = (name: string): string => kebab(name).replace(/-/g, '_');

/** The plural of the last word: category is categories, branch is branches. */
function buildPlural(name: string): string {
  // A y behind a consonant.
  if (/[^aeiou]y$/.test(name)) return `${name.slice(0, -1)}ies`;
  // A hissing sound at the end.
  return /(s|x|z|ch|sh)$/.test(name) ? `${name}es` : `${name}s`;
}

// The plurals buildPlural makes with es: addresses, boxes, branches, dishes; not caches, whose e is its own.
const PLURAL_ES = /(ss|x|zz|sh|(?<!\bca)ch)es$/;
// A word on us: buses, statuses; not houses, causes.
const PLURAL_US = /(?<![oa])uses$/;

// Words whose singular ends in ie, and those that are their own plural.
const SINGULAR_IE = /\b(mov|cook|calor|zomb)ies$/;
const UNCHANGED = /\b(series|species|news)$/;

/** The singular of the last word, the way back from its plural; a word that is no plural stays: address, status, analysis. */
export function buildSingular(name: string): string {
  if (UNCHANGED.test(name)) return name;
  if (SINGULAR_IE.test(name)) return name.slice(0, -1);
  // categories is category.
  if (/[^aeiou]ies$/.test(name)) return name.replace(/ies$/, 'y');
  if (PLURAL_ES.test(name) || PLURAL_US.test(name)) return name.slice(0, -2);
  // One s at the end, not the ss, us or is.
  return /[^siu]s$/.test(name) ? name.slice(0, -1) : name;
}

const FLAGS = ['unique', 'filter', 'fixed', 'readonly', 'computed'] as const;
type Flag = (typeof FLAGS)[number];

type Field = { name: string; type: string; optional: boolean; nullable: boolean; rules: string; flags: Set<Flag>; ref?: string; onDelete?: string; default?: string; from?: string };

const formatRules = (rules: [string, string | undefined][]): string => rules.map(([word, value]) => (value === undefined ? word : `${word}=${value}`)).join(' ');

function readField(value: unknown): Field {
  const text = joinPair(value);
  const line = typeof text === 'string' ? parseLine(text) : null;
  if (!line) throw refuse(`the field ${JSON.stringify(value)} is not name:TYPE`);
  const flags = new Set<Flag>();
  const field: Field = { name: line.name, type: line.type, optional: line.optional, nullable: false, rules: '', flags };
  const rules: [string, string | undefined][] = [];
  for (const [word, given] of splitRules(line.rules)) {
    if (given === undefined && (FLAGS as readonly string[]).includes(word)) flags.add(word as Flag);
    else if (word === 'nullable' && given === undefined) field.nullable = true;
    else if (word === 'ref' && given) field.ref = given;
    // on-delete and onDelete, nothing else.
    else if (/^on-?delete$/i.test(word) && given) field.onDelete = given;
    else if (word === 'default' && given !== undefined) field.default = given;
    else if (word === 'from' && given) field.from = given;
    else rules.push([word, given]);
  }
  if (line.list && !flags.has('computed')) throw refuse(`field ${line.name}: a list is no column`, 'Leave it out of the resource. Store its entries in a table of their own (tables:) and write the data types that hold the list by hand: an entry of the file with the name of a generated one replaces it.');
  if (line.list) field.type = `${line.type}[]`;
  if (field.onDelete && !field.ref) throw refuse(`field ${line.name}: on-delete needs ref=<table>`);
  if (flags.has('computed') && (field.ref || field.from || field.default !== undefined || flags.size > 1)) throw refuse(`field ${line.name}: a computed field has no column, so it takes no other word`);
  if (flags.has('readonly') && !field.optional && !field.nullable && field.default === undefined) throw refuse(`field ${line.name}: a readonly field needs a value when the row is made`, `Give it ${pickColumnType(field) === 'timestamptz' ? 'default=now()' : 'default=<value>'}, or ? when it is empty at first: '${line.name}:${line.type} readonly default=${pickColumnType(field) === 'timestamptz' ? 'now()' : '<value>'}', '${line.name}:${line.type}? readonly'.`);
  // An empty text is no id, so it is a broken rule and not an unknown row.
  if (field.ref && !rules.some(([word]) => word.startsWith('min') || word === 'pattern' || word === 'format')) rules.unshift(['min', '1']);
  field.rules = formatRules(rules);
  return field;
}

const COLUMNS: Record<string, string> = { string: 'text', text: 'text', uuid: 'text', integer: 'integer', int: 'integer', double: 'float8', number: 'float8', float: 'float8', boolean: 'boolean', bool: 'boolean', date: 'timestamptz', datetime: 'timestamptz', timestamp: 'timestamptz', timestamptz: 'timestamptz' };

/** The type of the column: a date-time is one in the database too, a plain date stays the text it is. The name of an enum is text. */
function pickColumnType(field: Field): string {
  if (field.ref) return 'uuid';
  // The rule as a word or as format=.
  if (/(^|\s)(format=)?date-?time(\s|$)/.test(field.rules)) return 'timestamptz';
  const isBuiltIn = field.type === field.type.toUpperCase() || field.type === field.type.toLowerCase();
  return (isBuiltIn && COLUMNS[field.type.toLowerCase()]) || 'text';
}

function buildColumn(field: Field): string {
  const words = [
    ...(field.flags.has('unique') ? ['unique'] : []),
    ...(field.ref ? [`ref=${field.ref}`] : []),
    ...(field.onDelete ? [`on-delete=${field.onDelete}`] : []),
    ...(field.default === undefined ? [] : [`default=${field.default}`]),
    ...(field.from === undefined ? [] : [`from=${snake(field.from)}`]),
  ];
  // What may be left out without a default, or be null, is empty then.
  const isNullable = field.nullable || (field.optional && field.default === undefined);
  return [`${snake(field.name)}:${pickColumnType(field)}${isNullable ? '?' : ''}`, ...words].join(' ');
}

const writeField = (field: Field, optional: boolean, words: string[]): string => [`${field.name}:${field.type}${optional ? '?' : ''}`, ...words.filter(Boolean)].join(' ');

/** A field as it comes in: with its rules, those with a pattern last. */
const writeInput = (field: Field, optional: boolean): string => writeField(field, optional, [field.nullable ? 'nullable' : '', field.rules]);

/** A field of the answer is always there; what the row does not have is null. */
const writeAnswer = (field: Field): string => writeField(field, false, [field.nullable || (field.optional && field.default === undefined) ? 'nullable' : '']);

function readUnique(given: unknown, fields: Field[]): string[][] {
  if (given === undefined) return [];
  const list = Array.isArray(given) ? given : [];
  const groups = (list.every((each) => typeof each === 'string') ? [list] : list) as unknown[];
  return groups.map((group) => {
    if (!Array.isArray(group) || group.length === 0) throw refuse('unique takes the fields that are unique together: [branchId, name]');
    return group.map((name) => {
      const field = fields.find((each) => each.name === name && !each.flags.has('computed'));
      if (!field) throw refuse(`unique names ${String(name)}, which is no stored field of the resource`);
      return snake(field.name);
    });
  });
}

const readPath = (entry: Entry): string => (entry.path === undefined ? `/${buildPlural(kebab(String(entry.name)))}` : String(entry.path));

/** What the endpoints of a resource share: who may call them, and the flow they are drawn on, the resource's own unless it names one. */
const readShared = (entry: Entry, name: string): Entry => ({ flow: entry.flow ?? name, ...(entry.callers === undefined ? {} : { callers: entry.callers }) });

/** The table, the data types and the endpoints one resource stands for. */
export function expandResource(entry: Entry): ResourceParts {
  const unknown = Object.keys(entry).filter((key) => !RESOURCE_KEYS.includes(key));
  if (unknown.length > 0) throw refuse(`unknown key ${unknown.join(', ')}`, `The keys of resources: ${RESOURCE_KEYS.join(', ')}.`);
  const singular = kebab(String(entry.name));
  if (entry.path === undefined && buildSingular(singular) !== singular) throw refuse(`write the name in the singular, such as ${buildSingular(singular)}`, `The path and the table get the plural. When ${singular} is the singular, give the path as well: path: /${singular}.`);
  const path = readPath(entry);
  const last = path.split('/').filter(Boolean).at(-1);
  if (!last || last.startsWith(':')) throw refuse(`the path ${path} must end with the name of the resource`, 'Such as /articles.');
  const without = entry.without === undefined ? [] : [entry.without].flat().map(String);
  const wrong = without.filter((name) => !ENDPOINTS.includes(name));
  if (wrong.length > 0) throw refuse(`without names ${wrong.join(', ')}`, `It takes ${ENDPOINTS.join(', ')}.`);
  const list = entry.list ?? 'array';
  if (list !== 'page' && list !== 'array') throw refuse(`list is ${String(list)}`, 'It takes array (the rows) or page (items and total, with limit and offset).');

  const fields = (Array.isArray(entry.fields) ? entry.fields : []).map(readField);
  if (fields.length === 0) throw refuse('the resource has no fields');
  const twice = fields.find((field, index) => field.name === 'id' || fields.findIndex((each) => each.name === field.name) !== index);
  if (twice) throw refuse(twice.name === 'id' ? 'id is there by itself' : `two fields are named ${twice.name}`, 'Every resource has an id that the service makes. Name each field once.');
  const inputs = fields.filter((field) => !field.flags.has('readonly') && !field.flags.has('computed'));
  const changeable = inputs.filter((field) => !field.flags.has('fixed'));
  const filters = fields.filter((field) => field.flags.has('filter'));
  const unique = readUnique(entry.unique, fields);

  const type = pascal(singular);
  const words = singular.replace(/-/g, ' ');
  const has = (name: string): boolean => !without.includes(name);
  const canUpdate = has('update') && changeable.length > 0;
  const isPage = list === 'page';
  const query = [...(isPage ? ['limit:INTEGER? min=1 max=100', 'offset:INTEGER? min=0'] : []), ...filters.map((field) => writeInput({ ...field, nullable: false }, true))];
  const owner = entry.service === undefined ? {} : { service: entry.service };
  const about = entry.description === undefined ? {} : { description: entry.description };
  const table: Entry = {
    name: snake(last),
    ...about,
    ...(entry.database === undefined ? {} : { database: entry.database }),
    columns: ['id:uuid pk', ...fields.filter((field) => !field.flags.has('computed')).map(buildColumn)],
    ...(unique.length > 0 ? { indexes: unique.map((columns) => ({ unique: true, columns })) } : {}),
  };
  const dataTypes: Entry[] = [
    ...(has('create') ? [{ name: `${type}Input`, fields: inputs.map((field) => writeInput(field, field.optional || field.default !== undefined)) }] : []),
    ...(canUpdate ? [{ name: `${type}Update`, fields: changeable.map((field) => writeInput(field, true)) }] : []),
    { name: type, ...about, fields: ['id:STRING', ...fields.map(writeAnswer)] },
    ...(has('list') && query.length > 0 ? [{ name: `${type}Filter`, fields: query }] : []),
    ...(has('list') && isPage ? [{ name: `${type}Page`, fields: [`items:${type}[]`, 'total:INTEGER'] }] : []),
  ];
  const one = `${path}/:id`;
  const endpoints: Entry[] = [
    ...(has('create') ? [{ name: `create ${words}`, method: 'POST', path, body: `${type}Input`, response: `201 ${type}` }] : []),
    ...(has('list') ? [{ name: `list ${buildPlural(words)}`, method: 'GET', path, ...(query.length > 0 ? { query: `${type}Filter` } : {}), response: isPage ? `200 ${type}Page` : `200 ${type}[]` }] : []),
    ...(has('get') ? [{ name: `get ${words}`, method: 'GET', path: one, response: `200 ${type}` }] : []),
    ...(canUpdate ? [{ name: `update ${words}`, method: 'PATCH', path: one, body: `${type}Update`, response: `200 ${type}` }] : []),
    ...(has('delete') ? [{ name: `delete ${words}`, method: 'DELETE', path: one, response: 204 }] : []),
  ].map((endpoint) => ({ ...owner, ...readShared(entry, last), ...endpoint }));
  return { tables: [table], 'data-types': dataTypes, endpoints };
}

/** An endpoint of the file below the path of a resource (/articles/:id/publish) has its callers and flow, unless it names its own. */
function inheritShared(endpoint: Entry, resources: Entry[]): Entry {
  const path = String(endpoint.path);
  const owner = resources.filter((each) => path === readPath(each) || path.startsWith(`${readPath(each)}/`)).sort((left, right) => readPath(right).length - readPath(left).length)[0];
  return owner ? { ...readShared(owner, readPath(owner).split('/').at(-1)!), ...endpoint } : endpoint;
}

/** Whether two endpoints answer the same requests; one without a service belongs to the only one there is. */
function isSameRoute(left: Entry, right: Entry): boolean {
  const [own, other] = [left, right].map((entry) => entry.service ?? entry.serviceId);
  return String(left.method ?? 'GET') === String(right.method ?? 'GET') && left.path === right.path && (own === undefined || other === undefined || own === other);
}

/**
 * The model of a file with its resources written out. An entry the file has itself wins over a generated one of its name,
 * and an endpoint over one of its method and path: that is how a resource gets a part of its own.
 */
export function expandResources(file: string, model: Entry): Entry {
  const { resources, ...rest } = model;
  if (resources === undefined || resources === null) return rest;
  if (!Array.isArray(resources)) throw refuse(`${file}: resources must be a list of entries`, 'Write each as a list item: resources:\n  - name: article\n    fields: [title:STRING]');
  const next: Entry = { ...rest };
  const parts = resources.map((entry: unknown, index) => {
    const name = (entry as { name?: unknown } | null)?.name;
    if (typeof name !== 'string' || name.trim() === '') throw refuse(`${file}: entry ${index + 1} of resources has no name`, 'Every entry is found by its name: give it one, in the singular.');
    try {
      return expandResource(entry as Entry);
    } catch (error) {
      throw error instanceof CliError ? refuse(`${file}: resources ${name}: ${error.message}`, error.hint) : error;
    }
  });
  for (const part of ['tables', 'data-types', 'endpoints'] as const) {
    // dataTypes and data_types are the same key.
    const key = Object.keys(rest).find((each) => kebab(each) === part) ?? part;
    const own = rest[key] ?? [];
    if (!Array.isArray(own)) continue;
    const entries = own.filter((entry): entry is Entry => typeof entry === 'object' && entry !== null);
    const names = new Set(entries.map((entry) => entry.name));
    next[key] = [...parts.flatMap((each) => each[part]).filter((entry) => !names.has(entry.name) && !(part === 'endpoints' && entries.some((each) => isSameRoute(each, entry)))), ...(part === 'endpoints' ? entries.map((entry) => inheritShared(entry, resources as Entry[])) : own)];
  }
  return next;
}
