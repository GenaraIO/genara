import { terminalWidth } from './wrap';

// How a command line prints what an API answered, for people first, the way kubectl does:
//   table    a list as one line per entry with the columns that tell entries apart; one entry as its plain fields,
//            what is nested only counted
//   details  everything, as YAML
//   json     everything, as JSON, for scripts and agents

export type ResultMode = 'table' | 'details' | 'json';

type Row = Record<string, unknown>;

const isRecord = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
const isScalar = (value: unknown): boolean => value === null || ['string', 'number', 'boolean'].includes(typeof value);

/** The entries of a list answer: an array, or the data of a page ({ data, total }). */
function listOf(value: unknown): { rows: Row[]; total?: number } | undefined {
  if (Array.isArray(value)) return value.every(isRecord) ? { rows: value } : undefined;
  if (isRecord(value) && Array.isArray(value.data) && value.data.every(isRecord)) return { rows: value.data, total: typeof value.total === 'number' ? value.total : undefined };
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------
// YAML

const YAML_WORDS = /^(?:true|false|yes|no|on|off|null|~|y|n)$/i;
// What YAML would read as something other than this string: a number, a date, an indicator at the start.
const NUMBER_LIKE = /^[-+]?(?:\d[\d_]*)?(?:\.\d*)?(?:e[-+]?\d+)?$|^0x[\da-f]+$|^[-+]?\.(?:inf|nan)$/i;
const DATE_LIKE = /^\d{4}-\d\d-\d\d/;
const INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`\s]/;

function yamlString(text: string, indent: string): string {
  if (text.includes('\n')) return `|-\n${text.split('\n').map((line) => `${indent}  ${line}`).join('\n')}`;
  const quoted =
    text === '' || YAML_WORDS.test(text) || NUMBER_LIKE.test(text) || DATE_LIKE.test(text) || INDICATOR.test(text) || /\s$/.test(text) || text.includes(': ') || text.includes(' #') || text.endsWith(':');
  return quoted ? JSON.stringify(text) : text;
}

const yamlScalar = (value: unknown, indent: string): string => (typeof value === 'string' ? yamlString(value, indent) : value === null || value === undefined ? 'null' : String(value));
const yamlKey = (key: string): string => (/^[A-Za-z0-9_.$-]+$/.test(key) && !YAML_WORDS.test(key) ? key : JSON.stringify(key));

function yamlLines(value: unknown, indent: string): string[] {
  if (Array.isArray(value)) {
    if (value.length === 0) return [`${indent}[]`];
    return value.flatMap((item) => {
      if (isScalar(item)) return [`${indent}- ${yamlScalar(item, indent)}`];
      const inner = yamlLines(item, `${indent}  `);
      return [`${indent}- ${inner[0]!.trimStart()}`, ...inner.slice(1)];
    });
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).filter(([, item]) => item !== undefined);
    if (entries.length === 0) return [`${indent}{}`];
    return entries.flatMap(([key, item]) => {
      if (isScalar(item)) return [`${indent}${yamlKey(key)}: ${yamlScalar(item, indent)}`];
      if (Array.isArray(item) && item.length === 0) return [`${indent}${yamlKey(key)}: []`];
      if (isRecord(item) && Object.keys(item).length === 0) return [`${indent}${yamlKey(key)}: {}`];
      return [`${indent}${yamlKey(key)}:`, ...yamlLines(item, Array.isArray(item) ? indent : `${indent}  `)];
    });
  }
  return [`${indent}${yamlScalar(value, indent)}`];
}

/** A value as YAML: maps, lists, strings quoted only where YAML would read them otherwise. */
export const toYaml = (value: unknown): string => yamlLines(value, '').join('\n');

// ---------------------------------------------------------------------------------------------------------------
// Table

const NAME_KEYS = ['name', 'slug', 'title', 'key', 'path', 'pluginPath', 'word'];
const TIME_KEYS = ['updatedAt', 'createdAt'];
// Fields a list leaves out: what a person does not read in a list.
const HIDDEN = new Set(['projectId', 'description', ...TIME_KEYS]);
// Wide enough for an id, which a person copies from a list into the next command.
const MAX_CELL = 36;
// Fields that say what kind an entry is come first among the extra columns.
const FIRST = /type|kind|status|state|version|method|enabled/i;
const MAX_EXTRA = 4;
// A second name a person types instead of the id, as the slug of a project: right after the name.
const HANDLE_KEYS = ['slug'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The id of another entry (a namespace, a user): a person reads little from it in a list, so it comes last.
const isReference = (key: string, rows: Row[]): boolean => /Id$/.test(key) && rows.every((row) => row[key] === null || row[key] === undefined || (typeof row[key] === 'string' && UUID.test(row[key] as string)));
const rank = (key: string, rows: Row[]): number => (FIRST.test(key) ? 0 : isReference(key, rows) ? 2 : 1);

const header = (key: string): string =>
  key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^is /i, '').replace(/ id$/i, '').toUpperCase();

/** How long ago: 45s, 12m, 5h, 3d, 7mo, 2y, as kubectl's AGE. */
export function formatAge(iso: string, now = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (Number.isNaN(seconds)) return '';
  const steps: [number, string][] = [[60, 's'], [60, 'm'], [24, 'h'], [30, 'd'], [12, 'mo']];
  let amount = seconds;
  for (const [size, unit] of steps) {
    if (amount < size) return `${amount}${unit}`;
    amount = Math.floor(amount / size);
  }
  return `${amount}y`;
}

// A nested entry that says what it is, by its label or name (the ends of a connection): that, not a count of its fields.
const named = (value: Row): string | undefined => (typeof value.label === 'string' ? value.label : typeof value.name === 'string' ? value.name : undefined);

const cell = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) return value.every(isScalar) && value.join(',').length <= MAX_CELL ? value.join(',') : String(value.length);
  if (isRecord(value)) return named(value) ?? `${Object.keys(value).length} fields`;
  return String(value).replace(/\s+/g, ' ');
};

const clip = (text: string, width: number): string => (text.length <= width ? text : `${text.slice(0, Math.max(1, width - 1))}…`);

type Column = { title: string; value: (row: Row) => string; keep?: boolean };

/** The columns that tell the entries apart: name, id, a few short fields, nested lists as counts, the age. */
function chooseColumns(rows: Row[], now: number): Column[] {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const columns: Column[] = [];
  const name = NAME_KEYS.find((key) => keys.includes(key));
  if (name) columns.push({ title: 'NAME', value: (row) => cell(row[name]), keep: true });
  const handle = HANDLE_KEYS.find((key) => key !== name && keys.includes(key));
  if (handle) columns.push({ title: header(handle), value: (row) => cell(row[handle]), keep: true });
  if (keys.includes('id') && name !== 'id') columns.push({ title: 'ID', value: (row) => cell(row.id), keep: true });
  const extra = keys.filter((key) => {
    if (key === name || key === handle || key === 'id' || HIDDEN.has(key)) return false;
    const values = rows.map((row) => row[key]);
    const shown = values.map(cell);
    // The same columns whatever the values: a column all entries leave empty goes, one they share stays (a list of
    // GET endpoints keeps its METHOD), unless it points at what they all belong to (the service of a list of its
    // endpoints). A long text does not fit a list.
    if (shown.every((text) => text === '')) return false;
    if (rows.length > 1 && new Set(shown).size === 1 && isReference(key, rows)) return false;
    // The ends of a connection are what the entry is, so they stay however long.
    return shown.every((text) => text.length <= MAX_CELL) || values.every((value) => isRecord(value) && named(value) !== undefined);
  });
  extra.sort((left, right) => rank(left, rows) - rank(right, rows));
  for (const key of extra.slice(0, MAX_EXTRA)) columns.push({ title: header(key), value: (row) => cell(row[key]) });
  const time = TIME_KEYS.find((key) => keys.includes(key));
  if (time) columns.push({ title: 'AGE', value: (row) => (typeof row[time] === 'string' ? formatAge(row[time] as string, now) : '') });
  if (columns.length === 0) for (const key of keys.slice(0, MAX_EXTRA)) columns.push({ title: header(key), value: (row) => cell(row[key]) });
  return columns;
}

/** One line per entry under a header, columns two spaces apart; what the width cannot hold is cut from the right. */
export function formatTable(rows: Row[], width?: number, now = Date.now()): string {
  const columns = chooseColumns(rows, now);
  const cells = rows.map((row) => columns.map((column) => column.value(row)));
  const widths = columns.map((column, index) => Math.max(column.title.length, ...cells.map((line) => line[index]!.length)));
  // Drop trailing columns until the line fits, but keep what names an entry (name, slug, id).
  let shown = columns.length;
  const kept = Math.max(2, columns.filter((column) => column.keep).length);
  const lineWidth = (count: number): number => widths.slice(0, count).reduce((sum, size) => sum + size, 0) + 3 * (count - 1);
  while (width !== undefined && shown > kept && lineWidth(shown) > width) shown -= 1;
  const render = (values: string[]): string =>
    values
      .slice(0, shown)
      .map((value, index) => (index === shown - 1 ? value : value.padEnd(widths[index]!)))
      .join('   ')
      .trimEnd();
  const lines = [render(columns.map((column) => column.title)), ...cells.map(render)];
  return width === undefined ? lines.join('\n') : lines.map((line) => clip(line, width)).join('\n');
}

const isEmpty = (value: unknown): boolean => value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0) || (isRecord(value) && Object.keys(value).length === 0);

/** One entry: its set plain fields as YAML, a nested list as a table below its name, a nested object counted. */
function formatSummary(value: Row, width?: number, now?: number): string {
  const plain: Row = {};
  const tables: string[] = [];
  for (const [key, item] of Object.entries(value)) {
    if (key === 'projectId' || isEmpty(item)) continue;
    const list = listOf(item);
    if (list) tables.push(`${yamlKey(key)}:`, ...formatTable(list.rows, width === undefined ? undefined : width - 2, now).split('\n').map((line) => `  ${line}`));
    else if (isScalar(item) || (Array.isArray(item) && item.every(isScalar))) plain[key] = item;
    else plain[key] = named(item as Row) ?? `${Object.keys(item as Row).length} fields`;
  }
  return [toYaml(plain), ...tables].join('\n');
}

/** The text to print for an answer in a mode. */
export function formatResult(value: unknown, mode: ResultMode, options: { width?: number; now?: number } = {}): string {
  if (mode === 'json') return JSON.stringify(value, null, 2);
  if (value === null || value === undefined || value === '') return 'done';
  if (mode === 'details') return toYaml(value);
  const list = listOf(value);
  if (list) {
    if (list.rows.length === 0) return 'nothing found';
    const table = formatTable(list.rows, options.width, options.now);
    return list.total !== undefined && list.total > list.rows.length ? `${table}\n${list.rows.length} of ${list.total}` : table;
  }
  return isRecord(value) ? formatSummary(value, options.width, options.now) : toYaml(value);
}

/** The mode the global options ask for: --json, --details, else the short form. */
export const resultMode = (flags: { json?: unknown; details?: unknown }): ResultMode => (flags.json === true ? 'json' : flags.details === true ? 'details' : 'table');

/** Prints an answer in the mode the global options ask for, at the terminal's width. */
export const printResult = (value: unknown, flags: { json?: unknown; details?: unknown }): void => {
  process.stdout.write(`${formatResult(value, resultMode(flags), { width: terminalWidth() })}\n`);
};
