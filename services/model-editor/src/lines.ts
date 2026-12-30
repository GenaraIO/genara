import { buildSingular } from '../../../packages/cli-kit/src/resource-forms';
import { CliError } from '../../../packages/core/src/errors';

// The one language of the model. Each line says one thing, and it is the same line as words of the command
// (`genara model add type Order id:STRING`) and as an entry of model.yaml (`add: [type Order id:STRING]`). KINDS is all
// of it: the grammar people read, how a line is read and how a stored entry is written back come from this table.

export type Entry = Record<string, unknown>;

/** What a stored entry needs to be written as a line: the names behind its ids. */
export type Names = { nameOf: (id: unknown) => string | undefined; columnOf: (tableId: unknown, columnId: unknown) => string | undefined };

export type Kind = {
  /** The word after `add`. */
  word: string;
  /** Its key in a model file and in the API. */
  resource: string;
  /** What follows the word, in EBNF. */
  rule: string;
  example: string;
  read: (words: Words) => Entry;
  /** The words behind the kind for a stored entry; left out for what is stored as other kinds. */
  write?: (row: Entry, names: Names) => string[];
  /** Whether a stored entry says more than its line can: applying the line would drop that. */
  hasMore?: (row: Entry) => boolean;
};

const HELP = 'genara model';
const refuse = (message: string, hint: string): CliError => new CliError('usage', message, hint);

// A word, whose quoted parts may hold spaces; a quote without its partner stands for itself.
const WORD = /(?:[^\s"']+|"[^"]*"|'[^']*'|["'])+/g;
// A quoted part of a word.
const QUOTED = /"([^"]*)"|'([^']*)'/g;

/** The words of a line, as a shell splits them. */
export const splitLine = (line: string): string[] => (line.match(WORD) ?? []).map((word) => word.replace(QUOTED, (_all, double?: string, single?: string) => double ?? single ?? ''));

/** A word as it stands in a line: in quotes when it holds a space. */
export const quoteWord = (word: string): string => (/\s/.test(word) || word === '' ? (word.includes("'") ? `"${word}"` : `'${word}'`) : word);

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];
const isMethod = (word: string | undefined): boolean => word !== undefined && METHODS.includes(word.toUpperCase());

// The start of a field or column: its name, ? and a colon, with the type right behind it or as the next word.
const FIELD_START = /^[A-Za-z_$][\w$-]*\??:(?:[A-Za-z_]|$)/;
// The status of an answer, alone or with its type in one word.
const STATUS = /^[1-5]\d\d(?:\s|$)/;

/** The words behind the kind, taken one after the other. */
class Words {
  private readonly rest: string[];
  readonly options: Record<string, string> = {};
  /** Every value of an option that may stand more than once. */
  readonly all: Record<string, string[]> = {};

  /** `keys` are the words with = that belong to the entry itself; they stand in front of its fields. */
  constructor(
    private readonly kind: { word: string; rule: string; example: string },
    words: string[],
    keys: string[],
  ) {
    const fields = words.findIndex((word) => FIELD_START.test(word));
    this.rest = words.filter((word, index) => {
      const at = word.indexOf('=');
      const key = at > 0 ? word.slice(0, at) : '';
      if (!keys.includes(key) || (fields !== -1 && index > fields)) return true;
      this.options[key] = word.slice(at + 1);
      (this.all[key] ??= []).push(word.slice(at + 1));
      return false;
    });
  }

  refuse(message: string): CliError {
    return refuse(message, `Write: ${this.kind.word} ${this.kind.rule}, such as: ${this.kind.example}`);
  }

  take(what: string): string {
    const word = this.rest.shift();
    if (word === undefined) throw this.refuse(`${this.kind.word}: the ${what} is missing`);
    return word;
  }

  next = (): string | undefined => this.rest.shift();
  peek = (at = 0): string | undefined => this.rest[at];
  takeRest = (): string[] => this.rest.splice(0);

  /** Refuses what nobody took, so that no word is dropped in silence. */
  end(): void {
    if (this.rest.length > 0) throw this.refuse(`${this.kind.word}: ${this.rest.join(' ')} is too much`);
  }

  /** The fields that are left, one text each: a word that starts none belongs to the field before it. */
  takeFields(): string[] {
    const fields: string[] = [];
    for (const word of this.takeRest()) {
      // A comma between fields is allowed; one inside a pattern is not touched.
      const text = word.replace(/,$/, '');
      if (text === '') continue;
      if (FIELD_START.test(text)) fields.push(text);
      else if (fields.length === 0) throw this.refuse(`${this.kind.word}: "${text}" is no name:type`);
      else fields.push(`${fields.pop()!} ${text}`);
    }
    return fields;
  }
}

const listOf = (value: string | undefined): string[] | undefined => value?.split(',').filter(Boolean);
const given = (entry: Entry): Entry => Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined));

const OPTIONS: Record<string, string[]> = {
  service: ['about'],
  database: ['about'],
  resource: ['about', 'path', 'list', 'without', 'unique', 'service', 'database'],
  type: ['about'],
  enum: ['about'],
  table: ['about', 'database', 'unique', 'index'],
  endpoint: ['about', 'name', 'body', 'query', 'params', 'headers', 'form'],
  function: ['about', 'input', 'output'],
  event: ['about'],
  cron: ['about', 'timezone'],
  actor: ['about', 'role'],
  tool: ['about'],
  variable: ['value'],
};

/** The name an endpoint gets from its method and path when the line gives none: POST /orders is `create order`. */
export function nameEndpoint(method: string, path: string): string {
  const parts = path.split('/').filter(Boolean);
  const words = parts.filter((part) => !part.startsWith(':')).map((part) => part.replace(/[-_]+/g, ' '));
  const last = words.at(-1);
  if (last === undefined) return `${method.toLowerCase()} root`;
  const owners = words.slice(0, -1).map(buildSingular);
  const isItem = parts.at(-1)!.startsWith(':');
  // /orders/:id/publish is something done to an order, /orders/:id/lines are things of it.
  const isAction = !isItem && parts.length > 1 && parts.at(-2)!.startsWith(':') && buildSingular(last) === last;
  if (isAction && method !== 'GET') return [last, ...owners].join(' ');
  const verb = { GET: isItem || buildSingular(last) === last ? 'get' : 'list', POST: 'create', PUT: 'replace', PATCH: 'update', DELETE: 'delete' }[method] ?? method.toLowerCase();
  return [verb, ...owners, verb === 'list' ? last : buildSingular(last)].join(' ');
}

/** Marks an endpoint whose name was not written: one that is there keeps its own. */
export const NAME_IS_MADE = 'nameIsMade';

/** Marks a table line without columns: its indexes join those of the table that is there. */
export const ADDS_INDEXES = 'addsIndexes';

function readAnswers(words: Words): string[] {
  const answers: string[] = [];
  let isOpen = false;
  for (const word of words.takeRest()) {
    const text = word.replace(/,$/, '');
    if (text === '' || text === '->') continue;
    if (STATUS.test(text)) {
      answers.push(text);
      isOpen = !text.includes(' ');
    } else if (isOpen) {
      answers.push(`${answers.pop()!} ${text}`);
      isOpen = false;
    } else if (answers.length === 0) {
      answers.push(`200 ${text}`);
    } else throw words.refuse(`endpoint: "${text}" is no answer`);
  }
  return answers;
}

const RULE_WORDS: [key: string, word: string][] = [
  ['minLength', 'min'], ['minItems', 'min'], ['minimum', 'min'], ['maxLength', 'max'], ['maxItems', 'max'], ['maximum', 'max'], ['format', 'format'], ['startsWith', 'startsWith'], ['endsWith', 'endsWith'],
  ['includes', 'includes'], ['exclusiveMinimum', 'exclusiveMinimum'], ['exclusiveMaximum', 'exclusiveMaximum'], ['multipleOf', 'multipleOf'], ['uniqueItems', 'uniqueItems'], ['pattern', 'pattern'],
];

function writeField(field: Entry, names: Names): string {
  const type = names.nameOf(field.enumId) ?? names.nameOf(field.dataTypeId) ?? String(field.dataTypeId);
  const constraints = (field.constraints ?? {}) as Entry;
  const rules = RULE_WORDS.filter(([key]) => constraints[key] !== undefined && constraints[key] !== null).map(([key, word]) => (constraints[key] === true ? word : `${word}=${String(constraints[key])}`));
  return [`${String(field.name)}:${type}${field.isArray ? '[]' : ''}${field.isRequired === false ? '?' : ''}`, ...(field.isNullable ? ['nullable'] : []), ...rules].join(' ');
}

const ON_DELETE: Record<string, string> = { Cascade: 'cascade', SetNull: 'set-null', Restrict: 'restrict' };

function writeColumn(column: Entry, table: Entry, names: Names): string {
  const isOnly = (ids: unknown): boolean => Array.isArray(ids) && ids.length === 1 && ids[0] === column.id;
  const indexes = (table.indexes ?? []) as { unique?: boolean; columns: { columnId: string }[] }[];
  const key = ((table.foreignKeys ?? []) as Entry[]).find((each) => isOnly(each.columnIds));
  const target = key && names.nameOf(key.targetTableId);
  const targetColumn = key && names.columnOf(key.targetTableId, (key.targetColumnIds as unknown[] | undefined)?.[0]);
  return [
    `${String(column.name)}:${String(column.type)}${column.nullable ? '?' : ''}`,
    ...(column.primaryKey ? ['pk'] : []),
    ...(indexes.some((index) => index.unique && isOnly(index.columns.map((each) => each.columnId))) ? ['unique'] : []),
    ...(target ? [`ref=${target}${targetColumn && targetColumn !== 'id' ? `.${targetColumn}` : ''}`] : []),
    ...(key && ON_DELETE[String(key.onDelete)] ? [`on-delete=${ON_DELETE[String(key.onDelete)]}`] : []),
    // The word gets its SQL quotes back when the line is read.
    ...(column.default === undefined || column.default === null ? [] : [`default=${String(column.default).replace(/^'([A-Za-z][\w-]*)'$/, '$1')}`]),
  ].join(' ');
}

/** The indexes no single column says by itself. */
function writeIndexes(table: Entry): string[] {
  const nameOf = (id: unknown): string => String(entriesOf(table.columns).find((column) => column.id === id)?.name ?? id);
  return entriesOf(table.indexes).filter((index) => !index.unique || entriesOf(index.columns).length > 1).map((index) => `${index.unique ? 'unique' : 'index'}=${entriesOf(index.columns).map((column) => nameOf(column.columnId)).join(',')}`);
}

const option = (key: string, value: unknown): string[] => (value === undefined || value === null || value === '' ? [] : [`${key}=${String(value)}`]);
const about = (row: Entry): string[] => option('about', row.description);
const entriesOf = (value: unknown): Entry[] => (Array.isArray(value) ? (value as Entry[]) : []);

export const TYPE_KEYS = [['body', 'bodyDatatypeId'], ['query', 'queryParamDatatypeId'], ['params', 'pathParamDatatypeId'], ['headers', 'headerDatatypeId'], ['form', 'formDatatypeId']] as const;

export const KINDS: Kind[] = [
  {
    word: 'service', resource: 'services', rule: 'name [ path ]          (* a program with a port of its own, for any number of resources *)', example: 'service orders /',
    read: (words) => given({ name: words.take('name'), baseUrl: words.next() }),
    write: (row) => [String(row.name), ...(row.baseUrl ? [String(row.baseUrl)] : []), ...about(row)],
  },
  {
    word: 'database', resource: 'databases', rule: 'name [ "relational" | "collection" ]  (* name: 2 to 63 of a-z 0-9 -, a letter first, no - last *)', example: 'database shop relational',
    read: (words) => ({ name: words.take('name'), kind: words.next()?.replace(/^document$/, 'collection') ?? 'relational' }),
    write: (row) => [String(row.name), String(row.kind ?? 'relational'), ...about(row)],
  },
  {
    word: 'enum', resource: 'enums', rule: 'name value { value }', example: 'enum OrderState open paid',
    read: (words) => {
      const name = words.take('name');
      const values = [words.take('first value'), ...words.takeRest()].map((word) => word.replace(/,$/, '')).filter(Boolean);
      return { name, values: values.every((value) => /^-?\d+$/.test(value)) ? values.map(Number) : values };
    },
    write: (row) => [String(row.name), ...entriesOf(row.members).map((member) => String(member.value)), ...about(row)],
  },
  {
    word: 'resource', resource: 'resources', rule: 'name { "path=" path | "list=page" | "without=" verb { "," verb } | "unique=" field { "," field } } field { field }', example: 'resource order customerId:STRING ref=customers filter  state:OrderState default=open readonly  note:STRING? max=200',
    read: (words) => {
      const { path, list, without, unique, service, database } = words.options;
      return given({ name: words.take('name'), path, list, without: listOf(without), unique: unique === undefined ? undefined : words.all.unique!.map((group) => group.split(',')), service, database, fields: words.takeFields() });
    },
  },
  {
    word: 'type', resource: 'data-types', rule: 'name { field }', example: 'type Payment amount:INTEGER min=1  method:STRING  tags:STRING[]?',
    read: (words) => ({ name: words.take('name'), fields: words.takeFields() }),
    hasMore: (row) => entriesOf(row.baseTypeIds).length > 0 || Boolean(row.declarationStyle) || entriesOf(row.fields).some((field) => ['description', 'ruleSetId', 'enumValues', 'dataTypePlugin'].some((key) => field[key])),
    write: (row, names) => [String(row.name), ...about(row), ...entriesOf(row.fields).map((field) => writeField(field, names))],
  },
  {
    word: 'table', resource: 'tables', rule: 'name [ "database=" name ] { ( "unique=" | "index=" ) column { "," column } } { column }  (* without a column: adds the indexes to a table that is there, also to the one of a resource *)', example: 'table order_tags id:uuid pk  order_id:uuid ref=orders on-delete=cascade  name:text',
    read: (words) => {
      const indexes = [...(words.all.unique ?? []).map((columns) => ({ unique: true, columns: columns.split(',') })), ...(words.all.index ?? []).map((columns) => ({ unique: false, columns: columns.split(',') }))];
      const name = words.take('name');
      const columns = words.takeFields();
      if (columns.length === 0 && indexes.length === 0) throw words.refuse(`table: ${name} has no column`);
      return given({ name, database: words.options.database, ...(columns.length > 0 ? { columns } : { [ADDS_INDEXES]: true }), indexes: indexes.length > 0 ? indexes : undefined });
    },
    hasMore: (row) =>
      entriesOf(row.foreignKeys).some((key) => entriesOf(key.columnIds).length > 1 || key.onDelete === 'NoAction') || entriesOf(row.indexes).some((index) => entriesOf(index.columns).some((column) => column.direction === 'desc'))
      || entriesOf(row.columns).some((column) => ['description', 'listType', 'enumId', 'enumValues'].some((key) => column[key])),
    write: (row, names) => [String(row.name), ...option('database', names.nameOf(row.databaseId)), ...writeIndexes(row), ...about(row), ...entriesOf(row.columns).map((column) => writeColumn(column, row, names))],
  },
  {
    word: 'endpoint', resource: 'endpoints', rule: '[ service ] method path { ( "body=" | "query=" | "params=" ) type } { status [ type [ "[]" ] ] }', example: 'endpoint orders POST /orders/:id/pay body=Payment 200 Order',
    read: (words) => {
      const { name, body, query, params, headers, form } = words.options;
      const service = isMethod(words.peek()) || words.peek()?.includes(' ') ? undefined : words.take('service');
      const [method, path] = takeRoute(words);
      const answers = readAnswers(words);
      return given({ name: name ?? nameEndpoint(method, path), ...(name ? {} : { [NAME_IS_MADE]: true }), service, method, path, body, query, params, headers, form, responses: answers.length > 0 ? answers : undefined });
    },
    write: (row, names) => [
      ...[names.nameOf(row.serviceId) ?? ''].filter(Boolean), String(row.method), String(row.path),
      ...(row.name === nameEndpoint(String(row.method), String(row.path)) ? [] : option('name', row.name)),
      ...TYPE_KEYS.flatMap(([word, key]) => option(word, names.nameOf(row[key]))),
      ...about(row),
      ...entriesOf(row.responseDataTypes).map((answer) => [String(answer.httpStatusCode), ...(answer.dataTypeId ? [`${names.nameOf(answer.dataTypeId) ?? String(answer.dataTypeId)}${answer.isArray ? '[]' : ''}`] : [])].join(' ')),
    ],
  },
  {
    word: 'function', resource: 'functions', rule: '[ service ] name [ "input=" type ] [ "output=" type ]', example: 'function orders chargeCard input=Payment',
    read: (words) => {
      const first = words.take('name');
      const second = words.next();
      const name = second ?? first;
      return given({ name, service: second === undefined ? undefined : first, input: words.options.input, output: words.options.output, description: words.options.about ?? name });
    },
    write: (row, names) => [names.nameOf(row.serviceId) ?? '', String(row.name), ...option('input', names.nameOf(row.inputDataTypeId)), ...option('output', names.nameOf(row.outputDataTypeId)), ...(row.description === row.name ? [] : about(row))].filter(Boolean),
  },
  {
    word: 'event', resource: 'events', rule: 'name type', example: 'event orderPaid Order',
    read: (words) => ({ name: words.take('name'), payloadDataTypeId: words.take('type of its payload') }),
    write: (row, names) => [String(row.name), ...[names.nameOf(row.payloadDataTypeId) ?? ''].filter(Boolean), ...about(row)],
  },
  {
    word: 'cron', resource: 'cron-jobs', rule: 'name schedule [ "timezone=" zone ]', example: "cron nightly '0 3 * * *'",
    read: (words) => ({ name: words.take('name'), schedule: [words.take('schedule'), ...words.takeRest()].join(' '), timezone: words.options.timezone ?? 'UTC' }),
    write: (row) => [String(row.name), String(row.schedule), ...(row.timezone === 'UTC' ? [] : option('timezone', row.timezone)), ...about(row)],
  },
  {
    word: 'actor', resource: 'actors', rule: 'name', example: 'actor admin',
    read: (words) => given({ name: words.take('name'), role: words.options.role }),
    write: (row) => {
      const role = (row.identity as { role?: string } | undefined)?.role;
      return [String(row.name), ...(role === row.name ? [] : option('role', role)), ...about(row)];
    },
  },
  {
    word: 'tool', resource: 'external-tools', rule: 'name', example: 'tool stripe',
    read: (words) => ({ name: words.take('name') }),
    write: (row) => [String(row.name), ...about(row)],
  },
  {
    word: 'variable', resource: 'variables', rule: 'name [ "secret" ] [ "value=" text ]', example: 'variable STRIPE_KEY secret',
    read: (words) => given({ name: words.take('name'), kind: words.next(), value: words.options.value }),
    write: (row) => [String(row.key ?? row.name), ...(row.kind === 'plaintext' || !row.kind ? [] : [String(row.kind)]), ...(row.kind === 'secret' ? [] : option('value', row.value))],
  },
];

/** `GET /orders`, as two words or as one in quotes. */
function takeRoute(words: Words): [method: string, path: string] {
  const [method = '', path] = words.take('method').split(/\s+/);
  if (!isMethod(method)) throw words.refuse(`endpoint: "${method}" is no method`);
  const route = path ?? words.take('path');
  if (!route.startsWith('/')) throw words.refuse(`endpoint: the path "${route}" starts with no /`);
  return [method.toUpperCase(), route];
}

// Other words for a kind: the names of the commands and of the keys of a file, in the singular and plural.
const KIND_WORDS: Record<string, string> = { 'data-type': 'type', datatype: 'type', 'cron-job': 'cron', 'external-tool': 'tool', role: 'actor', env: 'variable' };

/** The kind a word names, if it names one. */
export function readKind(word: string | undefined): Kind | undefined {
  const key = (word ?? '').toLowerCase();
  return KINDS.find((kind) => [kind.word, kind.resource, KIND_WORDS[key], KIND_WORDS[key.replace(/s$/, '')]].some((each) => each === key || each === kind.word && (KIND_WORDS[key] ?? KIND_WORDS[key.replace(/s$/, '')]) === kind.word));
}

export function findKind(word: string | undefined): Kind {
  const found = readKind(word);
  if (!found) throw refuse(word === undefined ? 'add what?' : `"${word}" is no kind of thing`, `The kinds: ${KINDS.map((kind) => kind.word).join(', ')}. \`${HELP}\` shows how each is written.`);
  return found;
}

/** The words after `add`, as the entry of a model file. */
export function readThing(words: string[]): { resource: string; entry: Entry } {
  const [word, ...rest] = words;
  const kind = findKind(word);
  const left = new Words(kind, rest, OPTIONS[kind.word] ?? []);
  const entry = kind.read(left);
  left.end();
  return { resource: kind.resource, entry: { ...(left.options.about === undefined ? {} : { description: left.options.about }), ...entry } };
}

/** A stored entry as the words after `add`. */
export const writeThing = (kind: Kind, row: Entry, names: Names): string | undefined => kind.write && [kind.word, ...writeKind(kind, row, names)].join(' ');

/** The words behind the kind for a stored entry, each as it stands in a line. */
export const writeKind = (kind: Kind, row: Entry, names: Names): string[] =>
  (kind.write?.(row, names) ?? []).map((word) => (FIELD_START.test(word) || STATUS.test(word) ? word : word.startsWith('about=') ? `about="${word.slice('about='.length).replace(/["\s]+/g, ' ')}"` : quoteWord(word)));

/** The lists whose entries a line names by their ids. */
export const NAMED_LISTS = ['services', 'databases', 'data-types', 'enums', 'tables'];

export const buildNames = (rows: Record<string, Entry[] | undefined>): Names => {
  const byId = new Map(NAMED_LISTS.flatMap((list) => (rows[list] ?? []).map((row) => [row.id, String(row.name)] as const)));
  return {
    nameOf: (id) => byId.get(String(id)),
    columnOf: (tableId, columnId) => ((rows.tables ?? []).find((table) => table.id === tableId)?.columns as { id: string; name: string }[] | undefined)?.find((column) => column.id === columnId)?.name,
  };
};

/** What one of a resource is called: the word of its lines, else the singular. */
export const nameKind = (resource: string): string => KINDS.find((kind) => kind.resource === resource)?.word ?? resource.replace(/s$/, '');

export type ConnectLine = { from: string; to: string; access?: string; flow?: string };

const JOINERS = new Set(['->', '→', '=>', 'to', '-']);
const ACCESS = ['read', 'readwrite'];
const CONNECT_HINT = "Name two ends, what calls first: connect World orders, connect 'POST /orders' stripe, connect reports shop read. A service stands for all its endpoints and functions; World is anyone, Signed in anyone signed in.";

/** The two ends of a connection: `GET /books` and `Signed in` are one end each, in quotes or not. */
export function readConnect(words: string[]): ConnectLine {
  const ends: string[] = [];
  let flow: string | undefined;
  for (let index = 0; index < words.length; index += 1) {
    const word = words[index]!;
    const following = words[index + 1];
    if (JOINERS.has(word)) continue;
    if (word.startsWith('flow=')) flow = word.slice('flow='.length);
    // `orders:GET /books` names the service too.
    else if (isMethod(word.split(':').at(-1)) && following?.startsWith('/')) ends.push(`${word} ${words[(index += 1)]!}`);
    else if (/^signed$/i.test(word) && /^in$/i.test(following ?? '')) ends.push(`${word} ${words[(index += 1)]!}`);
    else ends.push(word);
  }
  const access = ends.length === 3 && ACCESS.includes(ends[2]!) ? ends.pop() : undefined;
  if (ends.length !== 2) throw refuse(ends.length < 2 ? `connect names ${ends.length === 1 ? `only ${ends[0]}` : 'nothing'}` : `connect names ${ends.length} ends: ${ends.join(', ')}`, CONNECT_HINT);
  return { from: ends[0]!, to: ends[1]!, ...(access ? { access } : {}), ...(flow ? { flow } : {}) };
}

/** What a delete names: the kind, and the name of the thing or the method and path of an endpoint. */
export type DeleteLine = { kind: Kind; name: string; service?: string };

/** The keys of a model file that hold lines, and the words of the command that do the same. */
export const LINE_KEYS = ['add', 'connect', 'disconnect', 'delete'] as const;
export type Lines = Partial<Record<(typeof LINE_KEYS)[number], string[][]>>;

export function readDelete(words: string[]): DeleteLine {
  const [word, ...rest] = words;
  const kind = findKind(word);
  if (kind.word === 'endpoint' && rest.some((each) => each.startsWith('/') || each.includes(' /'))) {
    const left = new Words(kind, rest, []);
    const service = isMethod(left.peek()) || left.peek()?.includes(' ') ? undefined : left.take('service');
    const route = takeRoute(left).join(' ');
    left.end();
    return { kind, name: route, ...(service ? { service } : {}) };
  }
  if (rest.length === 0) throw refuse(`delete which ${kind.word}?`, `Name it: delete ${kind.example.split(' ').slice(0, 2).join(' ')}.`);
  return { kind, name: rest.join(' ') };
}

/** An entry of a list of lines: a text, or what YAML made of one with a colon and a space or with its fields as a list. */
export function readLineEntry(value: unknown): string[] {
  if (typeof value === 'string') return splitLine(value);
  if (typeof value === 'object' && value !== null && !Array.isArray(value) && Object.keys(value).length === 1) {
    const [head, rest] = Object.entries(value)[0]! as [string, unknown];
    if (typeof rest === 'string') return splitLine(`${head}: ${rest}`);
    if (Array.isArray(rest)) return [...splitLine(head), ...rest.flatMap(readLineEntry)];
  }
  throw refuse(`${JSON.stringify(value)} is no line`, 'Write each as a text: add:\n  - service orders /\n  - type Order id:STRING note:STRING?');
}

const END_TERM = `end     = "World" | "Signed in" | actor | service | method path | function | event | cron | database | tool ;
          (* World is anyone; a service stands for the endpoints and functions it has when the line is applied; what nothing is connected to stays closed *)`;
const FIELD_TERM = `field   = name ":" fieldtype [ "[]" ] [ "?" ] { rule } ;     (* [] a list, ? may be left out *)
fieldtype = "STRING" | "INTEGER" | "DOUBLE" | "BOOLEAN" | "DATE" | type | enum ;
rule    = "min=" n | "max=" n | "format=" ( "email" | "url" | "uuid" | "date" ) | "nullable" | "pattern=" regex     (* stands last: it takes the rest of the field *)`;
const RESOURCE_RULE_TERM = '        | in a resource also: "unique" | "ref=" table [ ondelete ] | "default=" value | "from=" oldname | "filter" | "fixed" | "readonly" | "computed" ;';
const ON_DELETE_TERM = `ondelete = "on-delete=" ( "cascade" | "set-null" | "restrict" | "no-action" ) ;
          (* left out: a row that is referred to cannot be deleted, that answers 409; an optional reference, ref= with ?, is emptied instead *)`;
const COLUMN_TERM = `column  = name ":" columntype [ "?" ] { "pk" | "unique" | "ref=" table [ ondelete ] | "default=" value | "from=" oldname } ;     (* from=: a new name for a column that is there, its rows stay *)
columntype = "text" | "uuid" | "integer" | "bigint" | "boolean" | "decimal" | "float8" | "timestamptz" | "date" | "jsonb" ;
          (* on SQLite integer holds up to 9007199254740991; bigint returns a BigInt, which JSON cannot write *)`;
const RESOURCE_TEXT = `A resource is a thing that is stored and served: the table orders, the types OrderInput, OrderUpdate and Order, and the
endpoints /orders and /orders/:id. Its id is there by itself. A type, table or endpoint you add yourself replaces the one of
that name. list=page: the list answers {items, total} and takes limit and offset; else it is an array. filter: the list can
be filtered by it; fixed: no update changes it; readonly: the service sets it, so it needs default= or ?; computed: in the
answer only; default=: may be left out of the body; from=: the old name of a field, its rows stay. unique= covers every
row, a condition is not possible.`;

/** The grammar: with FILE_EXAMPLE all a person or a model needs to write a model. The guide does not repeat it. */
export function describeLanguage(): string {
  const width = Math.max(...KINDS.map((kind) => kind.word.length)) + 2;
  const things = KINDS.map((kind, index) => `${index === 0 ? 'thing   = ' : '        | '}${`"${kind.word}"`.padEnd(width)} ${kind.rule}`);
  return `line    = "add" thing                       (* makes it; one of that name gets what the line says *)
        | "connect" end end [ "read" ]      (* the first may call, read or write the second *)
        | "disconnect" end end
        | "delete" kind name
        | "show" [ kind [ name ] ] ;        (* prints the model as such lines *)
${things.join('\n')} ;
${END_TERM}
${FIELD_TERM}
${RESOURCE_RULE_TERM}
${ON_DELETE_TERM}
${COLUMN_TERM}

${RESOURCE_TEXT}`;
}

// What the rule of a kind refers to.
const TERMS: Record<string, string[]> = { resource: [FIELD_TERM, RESOURCE_RULE_TERM, ON_DELETE_TERM, `\n${RESOURCE_TEXT}`], type: [FIELD_TERM], table: [COLUMN_TERM, ON_DELETE_TERM] };

/** The part of the language one kind needs, with its example as a line of a model file. */
export const describeKind = (kind: Kind): string => [`${kind.word} = "${kind.word}" ${kind.rule} ;`, ...(TERMS[kind.word] ?? []), '', 'In a file for `genara model apply`:', 'add:', `  - ${kind.example}`].join('\n');

/** The same lines as a file, a model that apply takes. */
export const FILE_EXAMPLE = `add:
  - service orders /
  - database shop
  - enum OrderState open paid
  - resource customer name:STRING min=1  email:STRING unique format=email
  - resource order list=page customerId:STRING ref=customers filter  state:OrderState default=open readonly  note:STRING? max=200
  - type Payment amount:INTEGER min=1  method:STRING  tags:STRING[]?  code:STRING pattern=^\\d{4}$
  - endpoint POST /orders/:id/pay body=Payment 200 Order
  - table order_tags unique=order_id,name id:uuid pk  order_id:uuid ref=orders on-delete=cascade  name:text
  - function orders remindUnpaid
  - cron nightly '0 3 * * *'
connect:
  - World orders
  - orders shop
  - nightly remindUnpaid`;
