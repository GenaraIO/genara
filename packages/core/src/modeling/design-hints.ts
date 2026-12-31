import { listColumnNames, listEnumColumnTypes, type EnumDefinition, type Table } from '@genara-io/model';

type Column = Table['columns'][number];
type ColumnType = Column['type'];
// Only what the hints read, so a table that is still being typed fits as well as a stored one.
export type HintTable = {
  id: string;
  name: string;
  columns: Pick<Column, 'id' | 'name' | 'type' | 'primaryKey' | 'listType' | 'enumId'>[];
  foreignKeys: Pick<Table['foreignKeys'][number], 'columnIds' | 'targetTableId'>[];
};
export type HintEnum = Pick<EnumDefinition, 'name' | 'kind'> & { id: string };

export type DesignHintKind = 'repeating-group' | 'copied-value' | 'unrelated-duplicate' | 'type-smell' | 'unlinked-enum';
// One way to resolve a hint; a hint lists every way that applies and leaves the choice to the caller.
export type DesignFix =
  | { kind: 'set-type'; column: string; type: ColumnType }
  | { kind: 'drop-column'; column: string }
  | { kind: 'set-reference'; column: string; targetTableId: string; targetTableName: string; targetColumn: string }
  | { kind: 'create-reference-table'; column: string; table: string; keyType: ColumnType }
  | { kind: 'extract-list'; column: string; table: string }
  | { kind: 'set-enum'; column: string; enumId: string; enumName: string };
export type DesignHint = {
  kind: DesignHintKind;
  tableId: string;
  tableName: string;
  column: string;
  // The values the message names; wording is the caller's job.
  params: Record<string, string>;
  fixes: DesignFix[];
};

// Names that recur in unrelated tables by convention, so a repeat says nothing about duplicated data.
const COMMON_COLUMNS = new Set(['id', 'name', 'title', 'description', 'status', 'type', 'created_at', 'updated_at', 'deleted_at']);
// A yes/no question as column name: is_active, has_access, can_edit, should_notify.
const FLAG_NAME = /^(is|has|can|should)_[a-z0-9_]+$/;
// A reference by naming convention: anything ending in "_id", e.g. customer_id.
const REFERENCE_NAME = /^([a-z0-9_]+)_id$/;
// Runs of spaces, dots and dashes in an enum name: each becomes one underscore, so "Activity Kind" reads as activity_kind.
const NAME_SEPARATORS = /[\s.-]+/g;
// A lower-case camelCase or PascalCase boundary, where a snake_case name gets its underscore.
const CASE_BOUNDARY = /([a-z0-9])([A-Z])/g;
const MAX_NAME = 63;

const buildSnakeCase = (value: string): string => value.replace(CASE_BOUNDARY, '$1_$2').toLowerCase().slice(0, MAX_NAME).replace(NAME_SEPARATORS, '_');
const listKeyColumns = (table: HintTable): Column[] => table.columns.filter((column) => column.primaryKey);
const collectForeignColumnIds = (table: HintTable) => new Set(table.foreignKeys.flatMap((foreignKey) => foreignKey.columnIds));

// customer_id → every other table named customer, customers, customeres or customer_* whose single key has the column's type.
function listReferenceFixes(table: HintTable, column: string, tables: HintTable[]): DesignFix[] {
  const prefix = REFERENCE_NAME.exec(buildSnakeCase(column))?.[1];
  if (!prefix) return [];
  const type = table.columns.find((each) => each.name === column)!.type;
  const named = new Set([prefix, `${prefix}s`, `${prefix}es`]);
  const others = tables.filter((other) => other.id !== table.id);
  const fixes: DesignFix[] = [];
  for (const other of others) {
    const otherName = buildSnakeCase(other.name);
    if (!named.has(otherName) && !otherName.startsWith(`${prefix}_`)) continue;
    const key = listKeyColumns(other);
    if (key.length === 1 && key[0]!.type === type) {
      fixes.push({ kind: 'set-reference', column, targetTableId: other.id, targetTableName: other.name, targetColumn: key[0]!.name });
    }
  }
  // No table of that name at all, so a new one is the only way to give the column a target.
  if (!others.some((other) => named.has(buildSnakeCase(other.name)))) {
    fixes.push({ kind: 'create-reference-table', column, table: prefix, keyType: type });
  }
  return fixes;
}

function listRepeatingGroups(table: HintTable): DesignHint[] {
  const extractable = listKeyColumns(table).length === 1;
  return table.columns
    .filter((column) => column.listType)
    .map((column) => ({
      kind: 'repeating-group',
      tableId: table.id,
      tableName: table.name,
      column: column.name,
      params: { column: column.name },
      fixes: extractable ? [{ kind: 'extract-list', column: column.name, table: `${table.name}_${column.name}`.slice(0, MAX_NAME) }] : [],
    }));
}

// customer_id → customer, plus the target's own name, so customer_name and client_name both match.
function listPrefixes(columns: string[], target: HintTable): string[] {
  const single = columns.length === 1 ? REFERENCE_NAME.exec(buildSnakeCase(columns[0]!))?.[1] : undefined;
  return [...new Set([single, buildSnakeCase(target.name)].filter((prefix): prefix is string => Boolean(prefix)))];
}

function listCopiedValues(table: HintTable, byId: Map<string, HintTable>): DesignHint[] {
  const hints: DesignHint[] = [];
  for (const foreignKey of table.foreignKeys) {
    const target = byId.get(foreignKey.targetTableId);
    if (!target || target.id === table.id) continue;
    const targetColumns = target.columns.filter((column) => !column.primaryKey).map((column) => column.name);
    for (const prefix of listPrefixes(listColumnNames(table, foreignKey.columnIds), target)) {
      for (const copied of targetColumns) {
        const wanted = `${prefix}_${buildSnakeCase(copied)}`;
        const column = table.columns.find((each) => buildSnakeCase(each.name) === wanted)?.name;
        if (column === undefined) continue;
        hints.push({
          kind: 'copied-value',
          tableId: table.id,
          tableName: table.name,
          column,
          params: { column, source: `${target.name}.${copied}` },
          fixes: [{ kind: 'drop-column', column }],
        });
      }
    }
  }
  return hints;
}

function isRelated(left: HintTable, right: HintTable): boolean {
  return left.foreignKeys.some((foreignKey) => foreignKey.targetTableId === right.id) || right.foreignKeys.some((foreignKey) => foreignKey.targetTableId === left.id);
}

function listUnrelatedDuplicates(tables: HintTable[]): DesignHint[] {
  const holders = new Map<string, HintTable[]>();
  for (const table of tables) {
    const foreign = collectForeignColumnIds(table);
    for (const column of table.columns) {
      if (column.primaryKey || foreign.has(column.id) || COMMON_COLUMNS.has(buildSnakeCase(column.name))) continue;
      holders.set(column.name, [...(holders.get(column.name) ?? []), table]);
    }
  }
  const hints: DesignHint[] = [];
  for (const [column, owners] of holders) {
    for (const table of owners) {
      const others = owners.filter((other) => other.id !== table.id && !isRelated(table, other));
      if (others.length === 0) continue;
      hints.push({
        kind: 'unrelated-duplicate',
        tableId: table.id,
        tableName: table.name,
        column,
        params: { column, others: others.map((other) => other.name).join(', ') },
        fixes: listReferenceFixes(table, column, tables),
      });
    }
  }
  return hints;
}

function listTypeSmells(table: HintTable, tables: HintTable[]): DesignHint[] {
  const foreign = collectForeignColumnIds(table);
  const hints: DesignHint[] = [];
  for (const column of table.columns) {
    const base = { kind: 'type-smell' as const, tableId: table.id, tableName: table.name, column: column.name };
    if (FLAG_NAME.test(buildSnakeCase(column.name)) && column.type !== 'boolean') {
      hints.push({ ...base, params: { column: column.name, type: column.type }, fixes: [{ kind: 'set-type', column: column.name, type: 'boolean' }] });
    } else if (!column.primaryKey && !foreign.has(column.id) && REFERENCE_NAME.test(buildSnakeCase(column.name))) {
      hints.push({ ...base, params: { column: column.name }, fixes: listReferenceFixes(table, column.name, tables) });
    }
  }
  return hints;
}

// kind → the one enum named kind or ending in _kind (ActivityKind) whose kind fits the column type.
function matchEnum(column: Column, enums: HintEnum[]): HintEnum | undefined {
  const columnName = buildSnakeCase(column.name);
  const matches = enums.filter((each) => {
    const named = buildSnakeCase(each.name);
    return (named === columnName || named.endsWith(`_${columnName}`)) && listEnumColumnTypes(each.kind).includes(column.type);
  });
  return matches.length === 1 ? matches[0] : undefined;
}

function listUnlinkedEnums(table: HintTable, enums: HintEnum[]): DesignHint[] {
  const foreign = collectForeignColumnIds(table);
  return table.columns.flatMap((column) => {
    if (column.enumId !== undefined || column.primaryKey || column.listType || foreign.has(column.id)) return [];
    const target = matchEnum(column, enums);
    if (!target) return [];
    const fixes: DesignFix[] = [{ kind: 'set-enum', column: column.name, enumId: target.id, enumName: target.name }];
    return [{ kind: 'unlinked-enum', tableId: table.id, tableName: table.name, column: column.name, params: { column: column.name, enum: target.name }, fixes } satisfies DesignHint];
  });
}

/** Normal-form and redundancy hints over all tables of a project; advice only, each with every fix that applies. */
export function listDesignHints(tables: HintTable[], enums: HintEnum[] = []): DesignHint[] {
  const byId = new Map(tables.map((table) => [table.id, table]));
  return [
    ...tables.flatMap((table) => [...listRepeatingGroups(table), ...listCopiedValues(table, byId), ...listTypeSmells(table, tables), ...listUnlinkedEnums(table, enums)]),
    ...listUnrelatedDuplicates(tables),
  ];
}
