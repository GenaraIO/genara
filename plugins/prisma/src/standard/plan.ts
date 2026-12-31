import { listColumnNames, primaryKeyOf, type Column, type Table } from '@genara-io/model';
import type { PluginContext, ResolvedDataType, ResolvedEndpoint } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';
import { isUpdateTime } from '../update-time.js';

type Spec = PluginContext['specData'];
type Field = { name: string; isRequired: boolean; isNullable?: boolean; isArray?: boolean; dataTypeId: string };

/** One field and its column: `read` makes the answer's value of a row, `write` and `filter` the column's of a body and a query. */
export type Pair = { field: string; column: string; read: string; write: string; filter: string };

/** A reference of a body: the field, and the table and column it has to be found in. */
export type Reference = { field: string; table: string; column: string };

/** An answer built from a row: the fields that are columns, and those somebody has to compute. */
export type Answer = { type: string; pairs: Pair[]; computed: string[] };

type Common = { endpoint: ResolvedEndpoint; table: Table; key: string };

/** An endpoint that does to one table what its method and path say, and nothing the model leaves open. */
export type StandardMethod =
  | (Common & { kind: 'create'; body: Pair[]; references: Reference[]; answer: Answer })
  | (Common & { kind: 'update'; body: Pair[]; references: Reference[]; answer: Answer })
  | (Common & { kind: 'list'; filters: Pair[]; hasLimit: boolean; hasOffset: boolean; isPage: boolean; order: string[]; answer: Answer })
  | (Common & { kind: 'get'; answer: Answer })
  | (Common & { kind: 'delete' });

// createdAt as created_at: an underscore before each capital inside, as the model file writes a column.
const toColumnName = (field: string): string => field.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/-/g, '_').toLowerCase();

// As in the schema: a field of the client starts with a letter.
export const buildFieldName = (column: string): string => (/^[A-Za-z]/.test(column) ? column : `c${column}`);

type Conversion = 'plain' | 'number' | 'moment' | 'day';

// How a value of a field type is kept in a column type; a pair that is not here has no obvious conversion.
const CONVERSIONS: Record<string, Partial<Record<Column['type'], Conversion>>> = {
  STRING: { text: 'plain', uuid: 'plain', timestamptz: 'moment', date: 'day' },
  INTEGER: { integer: 'plain', bigint: 'number' },
  DOUBLE: { float8: 'plain', integer: 'plain', decimal: 'number' },
  NUMBER: { float8: 'plain', integer: 'plain', decimal: 'number' },
  BOOLEAN: { boolean: 'plain' },
  DATE: { timestamptz: 'plain', date: 'plain' },
};

const listFields = (spec: Spec, type: ResolvedDataType): Field[] => type.fields.map((field) => spec.fields![field.id] as Field);

// The name of a field in the class genara/nestjs writes for its data type.
const nameProperty = (field: Field): string => TYPESCRIPT.renameProperty?.(field.name) ?? field.name;

function buildRead(field: Field, column: Column, conversion: Conversion): string {
  const value = `row.${buildFieldName(column.name)}`;
  // A field that may be null gets null, one that may only be absent is left out.
  const empty = field.isNullable ? 'null' : 'undefined';
  if (conversion === 'plain') return column.nullable && !field.isNullable ? `${value} ?? undefined` : value;
  if (conversion === 'number') return column.nullable ? `${value} === null ? ${empty} : Number(${value})` : `Number(${value})`;
  const text = `${value}${column.nullable ? '?' : ''}.toISOString()${conversion === 'day' ? '.slice(0, 10)' : ''}`;
  return column.nullable && field.isNullable ? `${text} ?? null` : text;
}

function buildInput(from: 'body' | 'query', field: Field, conversion: Conversion): string {
  const value = `${from}.${nameProperty(field)}`;
  if (conversion !== 'moment' && conversion !== 'day') return value;
  return field.isRequired && !field.isNullable ? `new Date(${value})` : `${value} && new Date(${value})`;
}

function findPair(spec: Spec, table: Table, field: Field): { pair: Pair; column: Column } | undefined {
  const column = (table.columns.find((each) => each.name === field.name) ?? table.columns.find((each) => each.name === toColumnName(field.name))) as (Column & { enumId?: string; listType?: unknown }) | undefined;
  const conversion = column && CONVERSIONS[(spec.dataTypes![field.dataTypeId]?.name ?? '').toUpperCase()]?.[column.type];
  // A column with an enum has a type of its own in the client; its values may be spelled differently there.
  if (!column || !conversion || field.isArray || column.listType || column.enumId) return undefined;
  return { column, pair: { field: nameProperty(field), column: buildFieldName(column.name), read: buildRead(field, column, conversion), write: buildInput('body', field, conversion), filter: buildInput('query', field, conversion) } };
}

/** The fields of a body with their columns; undefined when one has none, or could be null where the column cannot. */
function pairBody(spec: Spec, table: Table, type: ResolvedDataType, key: string): { pair: Pair; column: Column }[] | undefined {
  const pairs = listFields(spec, type).map((field) => {
    const found = findPair(spec, table, field);
    return found && !(field.isNullable && !found.column.nullable) && found.column.name !== key ? found : undefined;
  });
  return pairs.every((pair) => pair !== undefined) ? pairs : undefined;
}

/** What an answer takes from the row. A field without a column, or that is always there where the column may be empty, is computed. */
function planAnswer(spec: Spec, table: Table, type: ResolvedDataType | undefined, key: string): Answer | undefined {
  if (!type || type.isPredefined) return undefined;
  const pairs: Pair[] = [];
  const computed: string[] = [];
  let hasKey = false;
  for (const field of listFields(spec, type)) {
    const found = findPair(spec, table, field);
    if (!found || (found.column.nullable && field.isRequired && !field.isNullable)) computed.push(nameProperty(field));
    else {
      pairs.push(found.pair);
      hasKey ||= found.column.name === key;
    }
  }
  return hasKey ? { type: type.name, pairs, computed } : undefined;
}

/** The references of a body into a table of the same database, each to its key: the row has to be there. */
function listReferences(tables: Record<string, Table>, table: Table, body: { pair: Pair; column: Column }[]): Reference[] {
  return body.flatMap(({ pair, column }) => {
    const foreignKey = table.foreignKeys.find((each) => each.columnIds.length === 1 && listColumnNames(table, each.columnIds)[0] === column.name);
    const target = foreignKey && tables[foreignKey.targetTableId];
    if (!target || target.databaseId !== table.databaseId) return [];
    const [name] = listColumnNames(target, foreignKey.targetColumnIds);
    return primaryKeyOf(target).length === 1 && primaryKeyOf(target)[0] === name ? [{ field: pair.field, table: target.name, column: buildFieldName(name!) }] : [];
  });
}

const isInteger = (spec: Spec, field: Field): boolean => !field.isArray && spec.dataTypes![field.dataTypeId]?.name.toUpperCase() === 'INTEGER';

/** The type of the entries of a page, `{ items: T[], total }`; undefined for any other type. */
function findPageItem(spec: Spec, type: ResolvedDataType, resolve: (id: string) => ResolvedDataType | undefined): ResolvedDataType | undefined {
  const fields = listFields(spec, type);
  const items = fields.find((field) => field.name === 'items' && field.isArray);
  const total = fields.find((field) => field.name === 'total' && isInteger(spec, field));
  return fields.length === 2 && items && total ? resolve(items.dataTypeId) : undefined;
}

/**
 * What the endpoint does when it is a standard one: POST and GET on /things, GET, PATCH, PUT and DELETE on /things/:id, where
 * the table is called things and every field of the body or query is a column of it. Undefined for any other endpoint.
 */
export function planMethod(spec: Spec, databaseIds: string[], endpoint: ResolvedEndpoint, resolve: (id: string) => ResolvedDataType | undefined): StandardMethod | undefined {
  const { inputs, success, method } = endpoint;
  if (inputs.path || inputs.headers || inputs.form) return undefined;
  const tables = (spec.tables ?? {}) as Record<string, Table>;
  const texts = endpoint.path.flatMap((segment) => ('text' in segment ? [segment.text] : []));
  const isOne = 'param' in (endpoint.path.at(-1) ?? {});
  // More than one parameter, or one in the middle, is a rule of its own.
  if (endpoint.path.length - texts.length !== (isOne ? 1 : 0)) return undefined;
  const table = Object.values(tables).find((each) => databaseIds.includes(each.databaseId) && toColumnName(each.name) === toColumnName(texts.at(-1) ?? ''));
  const [key, ...more] = table ? primaryKeyOf(table) : [];
  const keyColumn = table?.columns.find((column) => column.name === key);
  // The path holds a text.
  if (!table || !key || more.length > 0 || !['uuid', 'text'].includes(keyColumn!.type)) return undefined;
  const common: Common = { endpoint, table, key: buildFieldName(key) };

  if (method === 'DELETE') return isOne && !success && !inputs.body && !inputs.query ? { ...common, kind: 'delete' } : undefined;
  if (method === 'GET' && !isOne) {
    if (inputs.body || !success) return undefined;
    const item = success.isArray ? success.dataType : findPageItem(spec, success.dataType, resolve);
    const answer = planAnswer(spec, table, item, key);
    const query = inputs.query ? listFields(spec, inputs.query) : [];
    const isRange = (field: Field): boolean => (field.name === 'limit' || field.name === 'offset') && isInteger(spec, field);
    const filters = query.filter((field) => !isRange(field)).map((field) => findPair(spec, table, field)?.pair);
    if (!answer || !filters.every((pair) => pair !== undefined)) return undefined;
    // Creation where the table knows it, then the key: made ids sort by creation too.
    const created = table.columns.find((column) => toColumnName(column.name) === 'created_at' && !column.nullable);
    const has = (name: string): boolean => query.some((field) => field.name === name && isRange(field));
    return { ...common, kind: 'list', filters, hasLimit: has('limit'), hasOffset: has('offset'), isPage: !success.isArray, order: [...(created ? [buildFieldName(created.name)] : []), common.key], answer };
  }
  if (inputs.query || success?.isArray) return undefined;
  const answer = planAnswer(spec, table, success?.dataType, key);
  if (!answer) return undefined;
  if (method === 'GET') return inputs.body ? undefined : { ...common, kind: 'get', answer };
  const body = inputs.body && !inputs.body.isPredefined ? pairBody(spec, table, inputs.body, key) : undefined;
  if (!body || body.length === 0) return undefined;
  const change = { ...common, body: body.map(({ pair }) => pair), references: listReferences(tables, table, body), answer };
  if (method === 'POST' && !isOne) {
    const given = new Set(listFields(spec, inputs.body!).filter((field) => field.isRequired).map((field) => toColumnName(field.name)));
    // The client makes a uuid and the time of the last change; any other column has to come from the body, a default, or be empty.
    const isFilled = (column: Column): boolean => given.has(toColumnName(column.name)) || column.nullable === true || column.default !== undefined || (column.name === key && column.type === 'uuid') || isUpdateTime(column);
    return table.columns.every(isFilled) ? { ...change, kind: 'create' } : undefined;
  }
  // PUT replaces the row: what may be left out would silently stay.
  const isWhole = listFields(spec, inputs.body!).every((field) => field.isRequired);
  return isOne && (method === 'PATCH' || (method === 'PUT' && isWhole)) ? { ...change, kind: 'update' } : undefined;
}
