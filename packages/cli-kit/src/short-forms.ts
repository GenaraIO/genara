import { COLUMN_TYPES, FieldConstraintsSchema, FIELD_CONSTRAINT_FORMATS } from '@genara-io/model';
import { CliError } from '../../core/src/errors';

// A column, a field and an answer of an endpoint in one line each, as `genara model … create` and `model apply` take
// them. They become the bodies the API knows before the call; what is an object already only gets its defaults.

type Entry = Record<string, unknown>;

const isEntry = (value: unknown): value is Entry => typeof value === 'object' && value !== null && !Array.isArray(value);
const refuse = (message: string, hint: string): CliError => new CliError('usage', message, hint);

export const FIELD_HINT = "Write name:TYPE, [] for a list, ? for optional, then the rules: 'title:STRING min=1 max=100', 'email:STRING format=email', 'tags:STRING[]?', 'isbn:STRING pattern=^\\d{10}$' (pattern last).";
export const COLUMN_HINT = `Write name:type, ? for nullable, then pk, unique, ref=<table>, on-delete=cascade, default=<value> or from=<old name> for a new name that keeps the rows: 'id:uuid pk', 'email:text unique', 'note:text?', 'book_id:uuid ref=books'. Types: ${COLUMN_TYPES.join(', ')}.`;
export const RESPONSE_HINT = "Write the status and the data type: '201 Book', '200 Book[]' for a list, 204 for no body.";

// name:TYPE with ? after the name or the end and [] after the type, then the words after a space.
const SHORT = /^([A-Za-z_$][\w$-]*)(\?)?:\s*([A-Za-z_][\w.-]*)(\[\])?(\?)?(?:\s+(.+))?$/;

type Parsed = { name: string; type: string; optional: boolean; list: boolean; rules: string };

export function parseLine(text: string): Parsed | null {
  const match = SHORT.exec(text.trim());
  if (!match) return null;
  // The words before a pattern, which may hold spaces and question marks itself.
  const [, words = '', pattern = ''] = /^(.*?)((?:^|\s)pattern=.*)?$/.exec(match[6] ?? '') ?? [];
  // A question mark that stands alone: `created:DATE readonly ?` is `created:DATE? readonly`.
  const rest = words.replace(/(^|\s)\?(?=\s|$)/g, '').trim();
  return { name: match[1]!, type: match[3]!, optional: Boolean(match[2] || match[5]) || rest !== words.trim(), list: Boolean(match[4]), rules: `${rest}${pattern}`.trim() };
}

// A rule behind a pattern: a word with a value anywhere, one without a value at the end. `^a b$` holds none.
const RULE_AFTER_PATTERN = /\s(?:(min|max|format|ref|from|default|on-?delete|minLength|maxLength|minimum|maximum|minItems|maxItems|startsWith|endsWith|includes)=\S*|(unique|nullable|filter|fixed|readonly|computed|uniqueItems)$)/i;

function readPattern(pattern: string): string {
  const rule = RULE_AFTER_PATTERN.exec(pattern)?.[0].trim();
  if (rule) throw refuse(`"${rule}" behind pattern= would be part of the pattern`, `A pattern takes the rest of its field, so it stands last: ${rule} pattern=${pattern.slice(0, pattern.search(/\s/))}`);
  return pattern;
}

/** The words of a rule list as key and value: `min=1 unique pattern=a b` is min=1, unique and pattern=`a b`, which takes the rest. */
export function splitRules(rules: string): [string, string | undefined][] {
  const found: [string, string | undefined][] = [];
  let rest = rules.trim();
  while (rest !== '') {
    if (rest.startsWith('pattern=')) return [...found, ['pattern', readPattern(rest.slice('pattern='.length))]];
    const [word] = rest.split(/\s+/, 1) as [string];
    const at = word.indexOf('=');
    found.push(at === -1 ? [word, undefined] : [word.slice(0, at), word.slice(at + 1)]);
    rest = rest.slice(word.length).trim();
  }
  return found;
}

// What a person or a model calls a built-in type of the fields, all lower or all upper case: `Text` may be a data type.
const FIELD_TYPE_WORDS: Record<string, string> = {
  string: 'STRING', text: 'STRING', uuid: 'STRING', int: 'INTEGER', integer: 'INTEGER', int32: 'INTEGER', int64: 'INTEGER', long: 'INTEGER',
  number: 'DOUBLE', float: 'DOUBLE', double: 'DOUBLE', decimal: 'DOUBLE', bool: 'BOOLEAN', boolean: 'BOOLEAN', date: 'DATE', datetime: 'DATE', timestamp: 'DATE', timestamptz: 'DATE',
};
const readFieldType = (type: string): string => (type === type.toLowerCase() || type === type.toUpperCase() ? (FIELD_TYPE_WORDS[type.toLowerCase()] ?? type) : type);
const COLUMN_TYPE_WORDS: Record<string, string> = { string: 'text', varchar: 'text', int: 'integer', bool: 'boolean', float: 'float8', double: 'float8', datetime: 'timestamptz', timestamp: 'timestamptz', json: 'jsonb' };

const CONSTRAINTS = ['minLength', 'maxLength', 'pattern', 'startsWith', 'endsWith', 'includes', 'format', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'multipleOf', 'minItems', 'maxItems', 'uniqueItems'];

// Other names of a format; the rest is spelled as the model spells it.
const FORMAT_WORDS: Record<string, string> = { datetime: 'date-time', uri: 'url' };

/** min and max mean the length of a text, the number of items of a list, the value of a number. */
function constraintKey(key: string, type: string, list: boolean): string {
  if (key !== 'min' && key !== 'max') return key;
  if (list) return `${key}Items`;
  return type === 'STRING' ? `${key}Length` : key === 'min' ? 'minimum' : 'maximum';
}

function readConstraints(given: [string, unknown][], field: { name: string; type: string; list: boolean }): Entry {
  const constraints: Entry = {};
  for (const [name, text] of given) {
    const word = text === undefined ? (FORMAT_WORDS[name] ?? name) : name;
    const raw = name === 'format' && typeof text === 'string' ? (FORMAT_WORDS[text] ?? text) : text;
    const format = raw === undefined && (FIELD_CONSTRAINT_FORMATS as readonly string[]).includes(word);
    const key = format ? 'format' : constraintKey(word, field.type, field.list);
    if (!CONSTRAINTS.includes(key)) throw refuse(`field ${field.name}: "${word}" is no rule`, `The rules: min, max, ${CONSTRAINTS.join(', ')}. ${FIELD_HINT}`);
    const value = format ? word : raw === undefined ? true : raw;
    constraints[key] = typeof value === 'string' && value !== '' && !['pattern', 'startsWith', 'endsWith', 'includes', 'format'].includes(key) ? (value === 'true' ? true : Number(value)) : value;
  }
  const checked = FieldConstraintsSchema.safeParse(constraints);
  if (!checked.success) throw refuse(`field ${field.name}: ${checked.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`, FIELD_HINT);
  return constraints;
}

/** `- title: STRING` is a pair in YAML: back to the line title:STRING. A pair with a key of the long form (name, id) is one only when its value starts with a built-in type. */
export function joinPair(value: unknown): unknown {
  if (!isEntry(value) || Object.keys(value).length !== 1) return value;
  const [key, text] = Object.entries(value)[0]!;
  if (typeof text !== 'string') return value;
  const line = parseLine(`${key}: ${text}`);
  if (!line) return value;
  const type = line.type.toLowerCase();
  const builtIn = type in FIELD_TYPE_WORDS || type in COLUMN_TYPE_WORDS || (COLUMN_TYPES as readonly string[]).includes(type);
  return !COLUMN_KEYS.includes(key) || builtIn ? `${key}:${text}` : value;
}

/**
 * One field of a data type for the API: a line, or an object that gets isRequired and isArray when it leaves them out.
 * The API keeps what a request does not name. A line says all of a field, so what it leaves out is cleared by name.
 */
export function expandField(value: unknown): unknown {
  if (isEntry(value)) {
    const type = typeof value.type === 'string' ? readFieldType(value.type) : value.type;
    const field = { isRequired: true, isArray: false, ...value, ...(type === undefined ? {} : { type }) } as Entry;
    if (isEntry(value.constraints)) field.constraints = readConstraints(Object.entries(value.constraints), { name: String(value.name), type: String(type), list: field.isArray === true });
    return field;
  }
  if (typeof value !== 'string') return value;
  const line = parseLine(value);
  if (!line) throw refuse(`the field "${value}" is neither name:TYPE nor an object`, FIELD_HINT);
  const type = readFieldType(line.type);
  // A field holds no rows, so its old name says nothing here; a line for a table and a type may carry it all the same.
  const rules = splitRules(line.rules).filter(([word, old]) => word !== 'from' || !old);
  const given = rules.filter(([word]) => word !== 'nullable');
  return {
    name: line.name,
    type,
    isRequired: !line.optional,
    isArray: line.list,
    isNullable: given.length < rules.length,
    constraints: given.length > 0 ? readConstraints(given, { name: line.name, type, list: line.list }) : null,
    // The name of an enum as the type puts its id here (names.ts).
    enumId: null,
  };
}

export type TableRow = { id: string; name?: string; columns?: { id: string; name: string; primaryKey?: boolean }[] };

/** bookId as the column name book_id: an underscore before each capital inside, lower case. */
const snake = (name: string): string => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase();

/** A stored table with a capital in a name came from a database written that way: its names stay as they are. */
const hasOwnCase = (table: TableRow | undefined): boolean => [table?.name ?? '', ...(table?.columns ?? []).map((column) => column.name)].some((name) => name !== name.toLowerCase());

const COLUMN_KEYS = ['id', 'name', 'type', 'nullable', 'listType', 'primaryKey', 'default', 'description', 'enumId', 'enumValues'];

const INDEX_KEYS = ['name', 'unique', 'columns'];
const INDEX_COLUMN_KEYS = ['columnId', 'direction'];
const FOREIGN_KEY_KEYS = ['columnIds', 'targetTableId', 'targetColumnIds', 'onDelete'];

/** The API drops a key it does not know here, and an index that loses its condition refuses rows it should take. */
function refuseUnknown(what: string, value: Entry, known: string[], note = ''): void {
  const unknown = Object.keys(value).filter((key) => !known.includes(key));
  if (unknown.length > 0) throw refuse(`${what}: unknown key ${unknown.join(', ')}`, `The keys: ${known.join(', ')}.${note}`);
}

type ReadColumn = { column: Entry; unique: boolean; ref?: string; onDelete?: string; from?: string };

const ON_DELETE: Record<string, string> = { cascade: 'Cascade', restrict: 'Restrict', noaction: 'NoAction', setnull: 'SetNull' };

/** What happens to the row when the one it refers to is deleted, in the API's spelling: set-null, "SET NULL" and SetNull are one. */
function readOnDelete(column: string, value: unknown): string {
  // Drops dashes, underscores and spaces.
  const action = ON_DELETE[String(value).replace(/[-_\s]/g, '').toLowerCase()];
  if (!action) throw refuse(`column ${column}: on-delete=${String(value)} is unknown`, 'It takes cascade, set-null, restrict or no-action.');
  return action;
}

function readColumn(value: unknown): ReadColumn {
  if (isEntry(value)) {
    const { unique, ref, references, pk, onDelete, from, ...column } = value;
    const target = ref ?? references;
    const unknown = Object.keys(column).filter((key) => !COLUMN_KEYS.includes(key));
    if (unknown.length > 0) throw refuse(`column ${String(value.name)}: ${unknown.join(', ')} is no field of a column`, `The fields: ${COLUMN_KEYS.join(', ')}, unique, ref. ${COLUMN_HINT}`);
    if (typeof column.type === 'string') column.type = COLUMN_TYPE_WORDS[column.type] ?? column.type;
    return { column: pk === true ? { ...column, primaryKey: true } : column, unique: unique === true, ...(typeof target === 'string' ? { ref: target } : {}), ...(onDelete === undefined ? {} : { onDelete: readOnDelete(String(value.name), onDelete) }), ...(typeof from === 'string' ? { from } : {}) };
  }
  const line = typeof value === 'string' ? parseLine(value) : null;
  if (!line || line.list) throw refuse(`the column "${typeof value === 'string' ? value : JSON.stringify(value)}" is neither name:type nor an object`, COLUMN_HINT);
  const read: ReadColumn = { column: { name: line.name, type: COLUMN_TYPE_WORDS[line.type.toLowerCase()] ?? line.type.toLowerCase(), ...(line.optional ? { nullable: true } : {}) }, unique: false };
  for (const [word, given] of splitRules(line.rules)) {
    if (word === 'pk' && given === undefined) read.column.primaryKey = true;
    else if (word === 'nullable' && given === undefined) read.column.nullable = true;
    else if (word === 'unique' && given === undefined) read.unique = true;
    else if (word === 'ref' && given) read.ref = given;
    else if (word === 'from' && given) read.from = given;
    // on-delete and onDelete, nothing else.
    else if (/^on-?delete$/i.test(word) && given) read.onDelete = readOnDelete(line.name, given);
    else if (word === 'default' && given !== undefined) read.column.default = given;
    else throw refuse(`column ${line.name}: "${given === undefined ? word : `${word}=${given}`}" is no rule of a column`, COLUMN_HINT);
  }
  return read;
}

// One bare word, not a call such as now(), a quoted text or a number: on a text column it can only mean the text.
const BARE_WORD = /^[A-Za-z][\w-]*$/;
// Nothing, or a pair of quotes with nothing between.
const EMPTY_TEXT = /^(''|"")?$/;
const SQL_WORDS = new Set(['null', 'current_timestamp', 'current_date', 'current_time']);

const isTime = (type: unknown): boolean => type === 'timestamptz' || type === 'date';

/** The default as SQL, as the API stores it: a bare word on a text column gets its quotes. */
function writeDefault(column: Entry): Entry {
  if (column.default === undefined || column.default === null) return column;
  // An empty text, with its quotes or without them, as a line of the model loses them.
  if (EMPTY_TEXT.test(String(column.default))) {
    if (column.type !== 'text') throw refuse(`column ${String(column.name)}: an empty default fits a text only`, `Write a value for ${String(column.type)}, or ? when it is empty at first. ${COLUMN_HINT}`);
    return { ...column, default: "''" };
  }
  // `now` and `now()` are one: the time the row is made.
  const value = isTime(column.type) && /^now$/i.test(String(column.default)) ? 'now()' : String(column.default);
  const text = column.type === 'text' && BARE_WORD.test(value) && !SQL_WORDS.has(value.toLowerCase());
  return { ...column, default: text ? `'${value}'` : value };
}

// More tables than this are not listed in a hint.
const MANY_TABLES = 12;

/** The table a name or an id means, with its columns. */
function findTable(tables: TableRow[], key: string): TableRow {
  const table = tables.find((row) => row.id === key) ?? tables.find((row) => row.name === key);
  if (table) return table;
  const names = tables.flatMap((row) => row.name ?? []);
  const alike = names.filter((name) => name.slice(0, 4) === key.slice(0, 4));
  const known = names.length <= MANY_TABLES ? `The tables: ${names.join(', ')}.` : alike.length > 0 ? `Alike: ${alike.join(', ')}.` : `None of the ${names.length} tables is named like it.`;
  throw refuse(`no table ${key} to refer to`, names.length > 0 ? `${known} Create ${key} first.` : `Create the table ${key} first, then the one that refers to it.`);
}

/** The id a name means; what is no name is an id already. The name first: the old name of a column may still be its id. */
const idIn = (columns: { id?: unknown; name?: unknown }[], key: unknown): unknown => columns.find((column) => column.name === key)?.id ?? key;

/** The tables a table refers to, by name or id: its refs and the targets of its foreign keys. */
export function namedTables(body: unknown): string[] {
  if (!isEntry(body)) return [];
  const refs = (Array.isArray(body.columns) ? body.columns : []).map((column) => (typeof column === 'string' ? /\sref=(\S+)/.exec(column)?.[1] : isEntry(column) ? (column.ref ?? column.references) : undefined));
  const keys = (Array.isArray(body.foreignKeys) ? body.foreignKeys : []).map((key) => (isEntry(key) ? key.targetTableId : undefined));
  return [...refs.map((ref) => (typeof ref === 'string' ? ref.split('.')[0] : undefined)), ...keys].filter((name): name is string => typeof name === 'string');
}

/** The table without its references to others, for two tables that refer to each other. */
export function withoutRefs(body: Entry): Entry {
  const { foreignKeys: _keys, ...rest } = body;
  if (!Array.isArray(rest.columns)) return rest;
  return {
    ...rest,
    columns: rest.columns.map((column) => {
      if (typeof column === 'string') return column.replace(/\sref=\S+/, '').replace(/\son-?delete=\S+/i, '');
      if (!isEntry(column)) return column;
      const { ref: _ref, references: _references, onDelete: _onDelete, ...own } = column;
      return own;
    }),
  };
}

/**
 * The id of each column. A stored one is found by its name, a renamed one (`from=`) by its old name: the id stays, and
 * with it the rows. An old name an earlier apply dropped is found in the table of the last pull, as long as the new one is
 * not pulled yet. A `from=` that has done its work says nothing more.
 */
function pickColumnIds(table: string, columns: ReadColumn[], stored: TableRow | undefined, pulled: TableRow | undefined): string[] {
  const findId = (row: TableRow | undefined, name: unknown): string | undefined => row?.columns?.find((column) => column.name === name)?.id;
  const names = new Set(columns.map(({ column }) => column.name));
  const taken = new Set<string>();
  const isStored = (name: string): boolean => (findId(stored, name) ?? findId(pulled, name)) !== undefined;
  const known = columns.map(({ column, from: given }) => {
    // dueAt finds the column of that name, else due_at.
    const from = given === undefined || isStored(given) ? given : snake(given);
    const own = findId(stored, column.name);
    const isPulled = own !== undefined && pulled?.columns?.some(({ id }) => id === own) === true;
    if (from === undefined || isPulled || (own !== undefined && !pulled)) return own;
    const old = findId(stored, from) ?? findId(pulled, from);
    if (old !== undefined && names.has(from)) throw refuse(`column ${String(column.name)}: from=${from}, but ${table} still lists ${from}`, `Take ${from} out: it is ${String(column.name)} from now on. For a second column leave from= out.`);
    return old ?? own;
  });
  for (const id of known) {
    if (id === undefined) continue;
    if (taken.has(id)) throw refuse(`two columns of ${table} come from the same one`, 'A column has one new name: leave from= out of the other.');
    taken.add(id);
  }
  return columns.map(({ column }, index) => {
    let id = known[index] ?? String(column.name);
    // The name may still be the id of the column that had it before.
    for (let count = 2; known[index] === undefined && taken.has(id); count += 1) id = `${String(column.name)}_${count}`;
    taken.add(id);
    return id;
  });
}

/**
 * A table for the API. A column without an id keeps the id of the stored column of its name, else its name is its id.
 * `ref` becomes a foreign key, `unique` an index; foreignKeys and indexes may name tables and columns instead of ids.
 */
export function expandTable(body: Entry, tables: TableRow[], stored?: TableRow, pulled?: TableRow): Entry {
  const next = { ...body };
  let columns: Entry[] = (stored?.columns ?? []) as Entry[];
  let unique: string[] = [];
  if (Array.isArray(body.columns)) {
    const read = body.columns.map(readColumn);
    const renamed = hasOwnCase(stored) || hasOwnCase(pulled) ? [] : read.map(({ column }) => String(column.name)).filter((name) => name !== snake(name));
    if (renamed.length > 0) throw refuse(`column names of a new table are lower case with underscores: ${renamed.map((name) => `${snake(name)} instead of ${name}`).join(', ')}`, 'Only columns are written this way; fields of data types and paths keep their camelCase names.');
    const invalid = read.find(({ column }) => typeof column.type === 'string' && !(COLUMN_TYPES as readonly string[]).includes(column.type));
    if (invalid) throw refuse(`column ${String(invalid.column.name)}: unknown type "${String(invalid.column.type)}"`, COLUMN_HINT);
    const ids = pickColumnIds(String(body.name ?? stored?.name ?? 'the table'), read, stored, pulled);
    columns = read.map(({ column }, index) => ({ id: ids[index], ...writeDefault(column) }));
    next.columns = columns;
    const refs = read.flatMap(({ column, ref, onDelete }) => {
      if (!ref && onDelete) throw refuse(`column ${String(column.name)}: on-delete needs ref=<table>`, COLUMN_HINT);
      if (!ref) return [];
      const [name, targetColumn] = ref.split('.') as [string, string | undefined];
      const target = findTable(tables, name);
      const key = targetColumn ? idIn(target.columns ?? [], targetColumn) : target.columns?.find((own) => own.primaryKey)?.id;
      if (!key) throw refuse(`table ${name} has no primary key to refer to`, `Name the column: ref=${name}.<column>.`);
      return [{ columnIds: [idIn(columns, column.name)], targetTableId: target.id, targetColumnIds: [key], ...(onDelete ? { onDelete } : {}) }];
    });
    unique = read.filter((each) => each.unique).map(({ column }) => String(idIn(columns, column.name)));
    if (refs.length > 0) next.foreignKeys = [...((body.foreignKeys as unknown[] | undefined) ?? []), ...refs];
  }
  if (Array.isArray(next.foreignKeys)) {
    next.foreignKeys = next.foreignKeys.map((key) => {
      if (isEntry(key)) refuseUnknown('a foreign key', key, FOREIGN_KEY_KEYS);
      if (!isEntry(key) || typeof key.targetTableId !== 'string') return key;
      const target = findTable(tables, key.targetTableId);
      const own = Array.isArray(key.columnIds) ? key.columnIds.map((id) => idIn(columns, id)) : key.columnIds;
      const there = Array.isArray(key.targetColumnIds) ? key.targetColumnIds.map((id) => idIn(target.columns ?? [], id)) : key.targetColumnIds;
      return { ...key, columnIds: own, targetTableId: target.id, targetColumnIds: there };
    });
  }
  if (Array.isArray(next.indexes)) {
    next.indexes = next.indexes.map((index) => {
      if (isEntry(index)) refuseUnknown('an index', index, INDEX_KEYS, ' An index covers every row of the table: a rule for some of the rows belongs in the service.');
      if (!isEntry(index) || !Array.isArray(index.columns)) return index;
      for (const column of index.columns) if (isEntry(column)) refuseUnknown('a column of an index', column, INDEX_COLUMN_KEYS);
      return { unique: false, ...index, columns: index.columns.map((column) => (typeof column === 'string' ? { columnId: idIn(columns, column) } : isEntry(column) ? { ...column, columnId: idIn(columns, column.columnId) } : column)) };
    });
  }
  if (unique.length > 0) {
    const listed = (next.indexes as unknown[] | undefined) ?? [];
    // `email:text unique` and a unique index over email alone say the same thing: one index.
    const isListed = (id: string) => listed.some((index) => isEntry(index) && index.unique === true && Array.isArray(index.columns) && index.columns.length === 1 && isEntry(index.columns[0]) && index.columns[0].columnId === id);
    next.indexes = [...listed, ...unique.filter((id) => !isListed(id)).map((columnId) => ({ unique: true, columns: [{ columnId }] }))];
  }
  return next;
}

/** An enum for the API: `values: [red, green]` lists the members, whose names are their values. */
export function expandEnum(body: Entry): Entry {
  const { values, ...rest } = body;
  const given = values ?? rest.members;
  if (!Array.isArray(given)) return body;
  const members = given.map((member) => (isEntry(member) ? member : { name: String(member), value: member }));
  return { kind: members.every((member) => typeof member.value === 'number') ? 'number' : 'string', ...rest, members };
}

// A status, then the data type with [] for a list; either may stand alone: `201 Book`, `200 Book[]`, `204`, `Book`.
const RESPONSE = /^(?:([1-5]\d\d)\b\s*:?\s*)?([A-Za-z_$][\w$-]*)?(\[\])?$/;

/** One answer of an endpoint for the API: `201 Book`, `200 Book[]`, `204` or `Book`, whose status is 200. */
export function expandResponse(value: unknown): unknown {
  if (typeof value === 'number') return { httpStatusCode: value };
  if (typeof value !== 'string') return value;
  const match = RESPONSE.exec(value.trim());
  if (!match || (!match[1] && !match[2]) || (match[3] && !match[2])) throw refuse(`the answer "${value}" is no status with a data type`, RESPONSE_HINT);
  return { httpStatusCode: match[1] ? Number(match[1]) : 200, ...(match[2] ? { dataTypeId: match[2], isArray: Boolean(match[3]) } : {}) };
}

// The short keys of an endpoint in a model file, and the API's.
const ENDPOINT_KEYS: Record<string, string> = { body: 'bodyDatatypeId', params: 'pathParamDatatypeId', query: 'queryParamDatatypeId', headers: 'headerDatatypeId', form: 'formDatatypeId' };
const TYPE_KEYS = new Set(Object.values(ENDPOINT_KEYS));

/** The data type an endpoint names; `body: {}` is an endpoint without a body. */
function readTypeName(key: string, value: unknown): unknown {
  if (!isEntry(value)) return value;
  if (Object.keys(value).length === 0) return null;
  throw refuse(`${key} holds fields, but takes the name of a data type`, `Write the fields under data-types and name the type here: ${key}: OrderInput.`);
}

/** An endpoint for the API: body, params, query, headers and form name data types, response or responses the answers. */
export function expandEndpoint(body: Entry): Entry {
  const { response, responses, ...rest } = body;
  const next: Entry = Object.fromEntries(Object.entries(rest).map(([key, value]) => (key in ENDPOINT_KEYS ? [ENDPOINT_KEYS[key]!, readTypeName(key, value)] : [key, value])));
  const given = responses ?? response ?? next.responseDataTypes;
  if (given === undefined || given === null) return next;
  // Also as a map of statuses: { 201: Book }.
  const list = Array.isArray(given) ? given : isEntry(given) && !('httpStatusCode' in given) ? Object.entries(given).map(([status, type]) => `${status} ${type ?? ''}`) : [given];
  return { ...next, responseDataTypes: list.map(expandResponse) };
}

const WRITES = new Set(['POST', 'PUT', 'PATCH']);
// /project-service/<project>/<resource>[/<id>], and the endpoints of a service.
const WRITTEN = /^(\/project-service\/[^/]+)\/(?:services\/[^/]+\/(endpoints)|(data-types|tables|enums))(?:\/([^/]+))?$/;

/** The request with the short forms of its body written out; `list` answers the tables a table refers to, `readPulled` a table as the last pull had it. */
export async function expandShortForms<T extends { method: string; path: string; body?: unknown }>(request: T, list: (path: string) => Promise<unknown>, readPulled: (tableId: string) => TableRow | undefined = () => undefined): Promise<T> {
  const match = WRITES.has(request.method) ? WRITTEN.exec(request.path) : null;
  if (!match || !isEntry(request.body)) return request;
  const [, base, endpoints, resource, id] = match;
  if (endpoints) {
    const endpoint = expandEndpoint(request.body);
    // A new endpoint has nothing to clear, and the API refuses null there.
    const kept = Object.entries(endpoint).filter(([key, value]) => value !== null || !TYPE_KEYS.has(key));
    return { ...request, body: request.method === 'POST' ? Object.fromEntries(kept) : endpoint };
  }
  if (resource === 'enums') return { ...request, body: expandEnum(request.body) };
  if (resource === 'data-types') return Array.isArray(request.body.fields) ? { ...request, body: { ...request.body, fields: request.body.fields.map(expandField) } } : request;
  const answer = id !== undefined || namedTables(request.body).length > 0 ? await list(`${base}/tables`) : [];
  const tables = (Array.isArray(answer) ? answer : ((answer as { data?: unknown } | null)?.data ?? [])) as TableRow[];
  const key = id === undefined ? undefined : decodeURIComponent(id);
  const stored = tables.find((row) => row.id === key || row.name === key);
  return { ...request, body: expandTable(request.body, tables, stored, stored && readPulled(stored.id)) };
}
