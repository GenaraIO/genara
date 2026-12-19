import type { EnumKind, EnumMember, EnumResponse, EnumValue } from "@core/schemas/enum";
import type { ColumnType, TableBody, TableResponse } from "@core/schemas/table";
import { listEnumColumnTypes } from "./model";

type Table = Pick<TableResponse, "id" | "name" | "databaseId" | "columns" | "foreignKeys"> &
  Partial<Pick<TableResponse, "description" | "indexes">>;

/** A modelled column that looks like a fixed list but is not tied to an enum yet. */
export type EnumCandidate = {
  tableId: string;
  table: string;
  databaseId: string;
  columnId: string;
  column: string;
  kind: EnumKind;
  /** A free enum name in Genara style: orders.status becomes OrderStatus. */
  enumName: string;
  /** The column default, the one value the model already knows. */
  knownValue?: string;
  /** The name reads like a fixed list (status, role, priority …); other text and number columns can be imported too. */
  suggested: boolean;
};

/** One way a column disagrees with its enum, with the change that settles it. */
export type EnumSyncIssue =
  | {
      kind: "type";
      tableId: string;
      table: string;
      columnId: string;
      column: string;
      type: ColumnType;
      expected: ColumnType;
    }
  | { kind: "values"; tableId: string; table: string; columnId: string; column: string; missing: EnumValue[] };

export type EnumSyncState = { databaseId: string; columns: number; issues: EnumSyncIssue[] };

// Column names that usually hold one of a few fixed values: status, order_status, user_role, priority …
const LIST_COLUMN =
  /^(?:[a-z0-9]+_)*(?:status|state|type|kind|role|level|priority|tier|category|mode|stage|phase|plan|gender|currency|country|language|locale|unit|channel|severity|visibility)$/;
// A word break in a snake_case or spaced name, where the next letter becomes upper case.
const WORD_BREAK = /[_\s-]+([a-z0-9])/g;
// Plural endings: categories → category, addresses → address, orders → order.
const PLURAL_IES = /ies$/;
const PLURAL_ES = /(ss|x|ch|sh)es$/;
const PLURAL_S = /([^s])s$/;
// A column default that is a plain SQL text literal, with an optional cast: 'open' or 'open'::text.
const TEXT_LITERAL = /^'((?:[^']|'')*)'(?:::[a-z_ ]+)?$/i;
// A whole number default, with an optional sign.
const NUMBER_LITERAL = /^-?\d{1,15}$/;
// A doubled quote inside an SQL literal, which stands for one quote.
const DOUBLED_QUOTE = /''/g;

/** The value a column default stands for, or nothing when it is an expression such as now(). */
export function readDefaultLiteral(value: string | undefined, kind: EnumKind): string | undefined {
  const trimmed = value?.trim() ?? "";
  if (kind === "number") return NUMBER_LITERAL.test(trimmed) ? trimmed : undefined;
  const match = TEXT_LITERAL.exec(trimmed);
  return match ? match[1]!.replace(DOUBLED_QUOTE, "'") : undefined;
}

const formatPascal = (value: string) =>
  value.charAt(0).toUpperCase() +
  value.slice(1).replace(WORD_BREAK, (_, letter: string) => letter.toUpperCase());

const formatSingular = (value: string) =>
  value.replace(PLURAL_IES, "y").replace(PLURAL_ES, "$1").replace(PLURAL_S, "$1");

/** orders.status → OrderStatus; a column that already names its owner keeps its own name. */
export function buildCandidateName(table: string, column: string, taken: Set<string>): string {
  const owner = formatSingular(table);
  const base = column.startsWith(`${owner}_`)
    ? formatPascal(column)
    : formatPascal(`${owner}_${column}`);
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}${n}`;
  taken.add(name.toLowerCase());
  return name;
}

const pickKind = (type: ColumnType): EnumKind | undefined => {
  if (listEnumColumnTypes("string").includes(type)) return "string";
  if (listEnumColumnTypes("number").includes(type)) return "number";
  return undefined;
};

/** Text and number columns of the modelled databases that are not tied to an enum; list-like names come first. */
export function findEnumCandidates(
  tables: Table[],
  enums: Pick<EnumResponse, "name">[],
): EnumCandidate[] {
  const taken = new Set(enums.map((each) => each.name.toLowerCase()));
  const candidates: EnumCandidate[] = [];
  for (const table of [...tables].sort((a, b) => a.name.localeCompare(b.name))) {
    const foreign = new Set(table.foreignKeys.flatMap((key) => key.columnIds));
    for (const column of table.columns) {
      if (
        column.enumId !== undefined ||
        column.primaryKey ||
        column.listType ||
        foreign.has(column.id)
      )
        continue;
      const kind = pickKind(column.type);
      if (!kind) continue;
      const knownValue = readDefaultLiteral(column.default, kind);
      candidates.push({
        tableId: table.id,
        table: table.name,
        databaseId: table.databaseId,
        columnId: column.id,
        column: column.name,
        kind,
        enumName: buildCandidateName(table.name, column.name, taken),
        ...(knownValue ? { knownValue } : {}),
        suggested: LIST_COLUMN.test(column.name),
      });
    }
  }
  return [
    ...candidates.filter((each) => each.suggested),
    ...candidates.filter((each) => !each.suggested),
  ];
}

function collectColumnIssues(
  table: Table,
  enumId: string,
  kind: EnumKind,
  values: Set<EnumValue>,
): EnumSyncIssue[] {
  const allowed = listEnumColumnTypes(kind);
  return table.columns.flatMap((column): EnumSyncIssue[] => {
    if (column.enumId !== enumId) return [];
    const issues: EnumSyncIssue[] = [];
    if (!allowed.includes(column.type)) {
      issues.push({
        kind: "type",
        tableId: table.id,
        table: table.name,
        columnId: column.id,
        column: column.name,
        type: column.type,
        expected: allowed[0]!,
      });
    }
    const missing = (column.enumValues ?? []).filter((value) => !values.has(value));
    if (missing.length > 0)
      issues.push({
        kind: "values",
        tableId: table.id,
        table: table.name,
        columnId: column.id,
        column: column.name,
        missing,
      });
    return issues;
  });
}

export type EnumShape = { kind: EnumKind; members: Pick<EnumMember, "value">[] };

/** Per database: how many columns use the enum and where they disagree with the given values and kind. */
export function collectEnumSync(
  enumId: string,
  shape: EnumShape,
  tables: Table[],
): EnumSyncState[] {
  const values = new Set<EnumValue>(shape.members.map((member) => member.value));
  const states = new Map<string, EnumSyncState>();
  for (const table of tables) {
    const columns = table.columns.filter((column) => column.enumId === enumId).length;
    if (columns === 0) continue;
    const state = states.get(table.databaseId) ?? {
      databaseId: table.databaseId,
      columns: 0,
      issues: [],
    };
    state.columns += columns;
    state.issues.push(...collectColumnIssues(table, enumId, shape.kind, values));
    states.set(table.databaseId, state);
  }
  return [...states.values()];
}

/** The body that replaces a table, with some of its columns changed. */
export function buildTableBody(
  table: Table,
  change: (column: TableResponse["columns"][number]) => TableResponse["columns"][number],
): TableBody {
  return {
    name: table.name,
    description: table.description ?? null,
    columns: table.columns.map(change),
    foreignKeys: table.foreignKeys,
    ...(table.indexes ? { indexes: table.indexes } : {}),
  };
}

/** A column settled with its enum: the type the kind needs, and only allowed values the enum still has. */
export function settleColumn(
  column: TableResponse["columns"][number],
  enumId: string,
  kind: EnumKind,
  values: Set<EnumValue>,
) {
  if (column.enumId !== enumId) return column;
  const allowed = listEnumColumnTypes(kind);
  const kept = column.enumValues?.filter((value) => values.has(value));
  const settled = { ...column, type: allowed.includes(column.type) ? column.type : allowed[0]! };
  // With none of its allowed values left, the column falls back to the whole enum.
  if (kept && kept.length > 0) settled.enumValues = kept;
  else delete settled.enumValues;
  return settled;
}

/** "orders.status, users.tier …": the first few candidates as a reading line. */
export const formatCandidatePaths = (
  candidates: Pick<EnumCandidate, "table" | "column">[],
  limit = 3,
): string =>
  candidates
    .slice(0, limit)
    .map((candidate) => `${candidate.table}.${candidate.column}`)
    .join(", ") + (candidates.length > limit ? " …" : "");
