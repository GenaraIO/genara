import { formatPythonDocstring, formatPythonString, PYTHON, PYTHON_LINE_LENGTH } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import { listColumnNames, primaryKeyOf, resolveColumnName, type Column, type ForeignKey, type Table, type TableIndex } from '@genara-io/model';
import { listOwnTables, planDatabaseEnums } from './enum-plan';
import type { EnumPlan, EnumUse, Enums } from './enums';

export type { EnumValue, Enums } from './enums';
type Tables = Record<string, Table>;
// The pinned library types predate enums on columns; this key is what such a column carries.
type EnumColumn = Column & { enumId?: string };

/** A call or bracket whose arguments `ruff format` may break onto their own lines, nested ones too. */
type Call = { head: string; args: Argument[]; tail: string };
type Argument = string | Call;

const POSTGRESQL = 'sqlalchemy.dialects.postgresql';
const INDENT = '    ';

// PostgreSQL's NAMEDATALEN - 1: a longer index name makes SQLAlchemy raise IdentifierError.
const MAX_IDENTIFIER_LENGTH = 63;

/** SQLAlchemy column type and Python annotation per spec column type; each name records its import. */
const TYPES: Record<Column['type'], (file: PythonWriter) => { sql: string; python: string }> = {
  text: (file) => ({ sql: file.use('sqlalchemy', 'Text'), python: 'str' }),
  uuid: (file) => ({ sql: file.use('sqlalchemy', 'Uuid'), python: file.use('uuid', 'UUID') }),
  integer: (file) => ({ sql: file.use('sqlalchemy', 'Integer'), python: 'int' }),
  bigint: (file) => ({ sql: file.use('sqlalchemy', 'BigInteger'), python: 'int' }),
  boolean: (file) => ({ sql: file.use('sqlalchemy', 'Boolean'), python: 'bool' }),
  decimal: (file) => ({ sql: file.use('sqlalchemy', 'Numeric'), python: file.use('decimal', 'Decimal') }),
  // Double, not Float: it renders DOUBLE PRECISION and reflects back as the same type, so autogenerate sees no change.
  float8: (file) => ({ sql: file.use('sqlalchemy', 'Double'), python: 'float' }),
  timestamptz: (file) => ({ sql: `${file.use('sqlalchemy', 'DateTime')}(timezone=True)`, python: file.use('datetime', 'datetime') }),
  date: (file) => ({ sql: file.use('sqlalchemy', 'Date'), python: file.use('datetime', 'date') }),
  jsonb: (file) => ({ sql: file.use(POSTGRESQL, 'JSONB'), python: file.use('typing', 'Any') }),
  bytea: (file) => ({ sql: file.use('sqlalchemy', 'LargeBinary'), python: 'bytes' }),
};

const ON_DELETE: Record<NonNullable<ForeignKey['onDelete']>, string> = {
  Cascade: 'CASCADE',
  Restrict: 'RESTRICT',
  NoAction: 'NO ACTION',
  SetNull: 'SET NULL',
};

// Names DeclarativeBase reserves on a mapped class, and the builtins the annotations use: a column must not rebind them.
const RESERVED_ATTRIBUTES = new Set(['metadata', 'registry', 'str', 'int', 'bool', 'bytes', 'list']);

// An integer or decimal literal, optionally negative.
const NUMBER_LITERAL = /^-?\d+(\.\d+)?$/;
// A SQL string literal: a quote inside only doubled, no backslash; optionally cast to a plain type name such as ::jsonb.
const STRING_LITERAL = /^'(?:[^'\\]|'')*'(?:::[a-z_][a-z0-9_]*)?$/i;
// One pair of single quotes around a text, as an enum default may be written.
const QUOTED = /^'(.*)'$/s;
// Exactly updated_at or updatedAt; a longer or otherwise written name is an ordinary column.
const UPDATE_TIME_NAME = /^updated(?:_at|At)$/;
// Keywords and calls a default may name besides literals, compared in lower case.
const KNOWN_EXPRESSIONS = new Set(['true', 'false', 'null', 'now()', 'current_timestamp', 'current_date', 'gen_random_uuid()', 'uuid_generate_v4()']);
// A carriage return or line feed: a `#` comment must stay on its line.
const LINE_BREAK = /[\r\n]+/g;

const isSafeDefault = (value: string): boolean => NUMBER_LITERAL.test(value) || STRING_LITERAL.test(value) || KNOWN_EXPRESSIONS.has(value.toLowerCase());

/** Prisma's generated index name (prisma-engines psl constraint_names.rs): table and columns cut so the suffix keeps 63 characters. */
export function buildIndexName(table: string, columns: string[], suffix: '_idx' | '_key'): string {
  return `${`${table}_${columns.join('_')}`.slice(0, MAX_IDENTIFIER_LENGTH - suffix.length)}${suffix}`;
}

const flattenArgument = (argument: Argument): string =>
  typeof argument === 'string' ? argument : `${argument.head}${argument.args.map(flattenArgument).join(', ')}${argument.tail}`;

/** A call as `ruff format` lays it out: flat, else its arguments on one indented line, else one per line with each nested call laid out the same way. */
function renderCall(indent: string, call: Call, suffix = ''): string {
  const flat = `${indent}${flattenArgument(call)}${suffix}`;
  if (flat.length <= PYTHON_LINE_LENGTH || call.args.length === 0) return flat;
  const inner = `${indent}${INDENT}${call.args.map(flattenArgument).join(', ')}`;
  if (inner.length <= PYTHON_LINE_LENGTH) return `${indent}${call.head}\n${inner}\n${indent}${call.tail}${suffix}`;
  const lines = call.args.map((argument) => (typeof argument === 'string' ? `${indent}${INDENT}${argument},` : renderCall(`${indent}${INDENT}`, argument, ',')));
  return `${indent}${call.head}\n${lines.join('\n')}\n${indent}${call.tail}${suffix}`;
}

/** `renderCall` at `indent`, written at the writer's current level, which adds that indentation back. */
const writeCall = (file: PythonWriter, indent: string, call: Call, suffix = ''): void => {
  file.line(renderCall(indent, call, suffix).split('\n').map((line) => line.slice(indent.length)).join('\n'));
};

/** Python attribute per column of one table: a column whose own name works keeps it, a renamed one takes a free name. */
function planAttributes(table: Table): Map<string, string> {
  const wanted = table.columns.map((column) => [column.name, RESERVED_ATTRIBUTES.has(column.name) ? `${column.name}_` : PYTHON.propertyName(column.name)] as const);
  const taken = new Set(wanted.filter(([name, attribute]) => name === attribute).map(([name]) => name));
  return new Map(wanted.map(([name, attribute]) => [name, name === attribute ? name : PYTHON.uniqueName(attribute, taken)]));
}

/** The SQL type of a column: a string enum becomes the PostgreSQL enum type of the SQL under its name, or stays the plain type where the SQL writes a CHECK. */
function pickSqlType(column: EnumColumn, use: EnumUse | undefined, file: PythonWriter): { sql: Argument; python: string; note?: string } {
  const base = TYPES[column.type](file);
  if (use === undefined) return base;
  if (use.enumName === undefined) return { ...base, ...(use.note === undefined ? {} : { note: use.note.replace(LINE_BREAK, ' ') }) };
  const values = [...use.members.keys()].map((value) => formatPythonString(String(value)));
  return { sql: { head: `${file.use('sqlalchemy', 'Enum')}(`, args: [...values, `name=${formatPythonString(use.enumName)}`], tail: ')' }, python: 'str' };
}

function buildDefault(column: EnumColumn, table: Table, soleUuidKey: boolean, file: PythonWriter): string | null {
  const value = column.default;
  if (value === undefined) return soleUuidKey ? `default=${file.use('uuid', 'uuid4')}` : null;
  // An enum default is a member's value, written bare or quoted; SQLAlchemy adds the SQL quotes itself.
  if (column.enumId !== undefined && column.type === 'text') return `server_default=${formatPythonString(QUOTED.exec(value)?.[1]?.replaceAll("''", "'") ?? value)}`;
  if (value === 'now()') return `server_default=${file.use('sqlalchemy', 'func')}.now()`;
  if (!isSafeDefault(value)) {
    throw new Error(
      `${table.name}.${column.name}: the default ${JSON.stringify(value)} is no SQL literal and none of now(), CURRENT_TIMESTAMP, CURRENT_DATE, gen_random_uuid(), uuid_generate_v4(). genara/sqlalchemy writes no other expression into the schema; change the default in Genara.`,
    );
  }
  return `server_default=${file.use('sqlalchemy', 'text')}(${formatPythonString(value)})`;
}

/** Makes the time a row last changed set itself. In Python, not func.now(): an AsyncSession cannot read back a value the database made on update. */
function buildUpdateTime(column: EnumColumn, file: PythonWriter): string[] {
  if (!UPDATE_TIME_NAME.test(column.name) || column.type !== 'timestamptz' || column.primaryKey || column.listType) return [];
  const now = `lambda: ${file.use('datetime', 'datetime')}.now(${file.use('datetime', 'UTC')})`;
  return [...(column.default === undefined ? [`default=${now}`] : []), `onupdate=${now}`];
}

function writeColumn(column: EnumColumn, table: Table, attribute: string, key: string[], use: EnumUse | undefined, file: PythonWriter): void {
  const typed = pickSqlType(column, use, file);
  let sql = typed.sql;
  let python = typed.python;
  if (column.listType) {
    sql = { head: `${file.use(POSTGRESQL, 'ARRAY')}(`, args: [sql], tail: ')' };
    python = `list[${python}]`;
  }
  const soleKey = key.length === 1 && key[0] === column.name;
  const args: Argument[] = [
    ...(attribute === column.name ? [] : [formatPythonString(column.name)]),
    sql,
    ...(column.primaryKey ? ['primary_key=True'] : []),
    // Prisma writes `Int @id` with no default; SQLAlchemy's "auto" would make the same key SERIAL.
    ...(soleKey && (column.type === 'integer' || column.type === 'bigint') ? ['autoincrement=False'] : []),
    ...[buildDefault(column, table, soleKey && column.type === 'uuid', file)].filter((each): each is string => each !== null),
    ...buildUpdateTime(column, file),
    ...(column.description ? [`comment=${formatPythonString(column.description)}`] : []),
  ];
  const annotation = column.nullable && !column.primaryKey ? `${python} | None` : python;
  if (typed.note !== undefined) file.line(`# ${typed.note}`);
  const head = `${attribute}: ${file.use('sqlalchemy.orm', 'Mapped')}[${annotation}] = ${file.use('sqlalchemy.orm', 'mapped_column')}(`;
  writeCall(file, INDENT, { head, args, tail: ')' });
}

const isPrefix = (columns: string[], key: string[]): boolean => columns.every((column, index) => key[index] === column);

function buildTableArgs(table: Table, tables: Tables, databaseId: string, file: PythonWriter): { args: Call[]; notes: string[] } {
  const key = primaryKeyOf(table);
  const args: Call[] = [];
  const notes: string[] = [];
  const indexes = table.indexes ?? [];
  for (const foreignKey of table.foreignKeys) {
    const target = tables[foreignKey.targetTableId];
    if (!target) continue;
    if (target.databaseId !== databaseId) {
      notes.push(`# logical reference to ${target.name}(${listColumnNames(target, foreignKey.targetColumnIds).join(', ')}) in another database: not enforced`);
      continue;
    }
    const columns = listColumnNames(table, foreignKey.columnIds);
    const targetColumns = listColumnNames(target, foreignKey.targetColumnIds);
    const targets = targetColumns.map((column) => formatPythonString(`${target.name}.${column}`));
    args.push({
      head: `${file.use('sqlalchemy', 'ForeignKeyConstraint')}(`,
      args: [
        { head: '[', args: columns.map(formatPythonString), tail: ']' },
        { head: '[', args: targets, tail: ']' },
        ...(foreignKey.onDelete ? [`ondelete=${formatPythonString(ON_DELETE[foreignKey.onDelete])}`] : []),
      ],
      tail: ')',
    });
    // The lookup index Prisma adds for a foreign key no other index starts with.
    const covered = indexes.some((index) => isPrefix(columns, index.columns.map((column) => resolveColumnName(table, column.columnId))));
    if (!isPrefix(columns, key) && !covered) {
      const name = buildIndexName(table.name, columns, '_idx');
      args.push({ head: `${file.use('sqlalchemy', 'Index')}(`, args: [formatPythonString(name), ...columns.map(formatPythonString)], tail: ')' });
    }
  }
  for (const index of indexes) args.push(buildIndex(table, index, file));
  return { args, notes };
}

function buildIndex(table: Table, index: TableIndex, file: PythonWriter): Call {
  const columns = index.columns.map((column) => resolveColumnName(table, column.columnId));
  const name = index.name ?? buildIndexName(table.name, columns, index.unique ? '_key' : '_idx');
  const parts = index.columns.map((column, position) => {
    if (column.direction !== 'desc') return formatPythonString(columns[position]!);
    return `${file.use('sqlalchemy', 'text')}(${formatPythonString(`${columns[position]} DESC`)})`;
  });
  return { head: `${file.use('sqlalchemy', 'Index')}(`, args: [formatPythonString(name), ...parts, ...(index.unique ? ['unique=True'] : [])], tail: ')' };
}

type ClassPlan = { tableId: string; table: Table; className: string; attributes: Map<string, string> };

function writeClass(plan: ClassPlan, tables: Tables, databaseId: string, enums: EnumPlan, file: PythonWriter): void {
  const { table } = plan;
  const key = primaryKeyOf(table);
  const { args, notes } = buildTableArgs(table, tables, databaseId, file);
  file.line().line().line(`class ${plan.className}(Base):`);
  // At level 0: the docstring brings its own indentation, continuation lines included.
  if (table.description) file.line(formatPythonDocstring(table.description, INDENT)).line();
  file.indent(() => {
    file.line(`__tablename__ = ${formatPythonString(table.name)}`);
    // One entry fits on its line as `(X,)`; that comma is syntax, so ruff format joins it when it fits.
    const single = args.length === 1 ? `${INDENT}__table_args__ = (${flattenArgument(args[0]!)},)` : '';
    if (args.length === 1 && single.length <= PYTHON_LINE_LENGTH) file.line(single.trimStart());
    else if (args.length > 0) {
      file.line('__table_args__ = (');
      file.indent(() => args.forEach((arg) => writeCall(file, INDENT.repeat(2), arg, ',')));
      file.line(')');
    }
    for (const note of notes) file.line(note);
    file.line();
    for (const column of table.columns) writeColumn(column, table, plan.attributes.get(column.name)!, key, enums.useFor(plan.tableId, column.name), file);
  });
}

/**
 * The tables of one database as SQLAlchemy 2.0 declarative classes on their own `Base`. A foreign key
 * inside the database is a constraint; one into another database stays a plain column with a note.
 */
export function renderModels(databaseId: string, databaseName: string, tables: Tables, enums: Enums = {}): string {
  const taken = new Set(['Base']);
  const plans: ClassPlan[] = listOwnTables(databaseId, tables).map(([tableId, table]) => ({
    tableId,
    table,
    className: PYTHON.uniqueName(PYTHON.className(table.name, 'table'), taken),
    attributes: planAttributes(table),
  }));
  // Class and attribute names keep their spelling; an import they would shadow gets an alias instead.
  const declared = plans.flatMap((plan) => [plan.className, ...plan.attributes.values()]);
  const file = createPythonWriter().declare('Base', ...new Set(declared));
  file.line().line(`class Base(${file.use('sqlalchemy.orm', 'DeclarativeBase')}):`);
  file.indent(() => file.line('pass'));
  const enumPlan = planDatabaseEnums(databaseId, tables, enums);
  for (const plan of plans) writeClass(plan, tables, databaseId, enumPlan, file);
  const docstring = formatPythonDocstring(`Tables of the ${databaseName} database. Generated from Genara: change them there, not here.`, '');
  return `${docstring}\n\n${file}`;
}
