import type { DataTypeResponse } from "@core/schemas/data-type";
import type { EnumResponse } from "@core/schemas/enum";
import type { CreateTableRequest, TableBody, TableResponse } from "@core/schemas/table";
import { extractedTable } from "./design-hints";
import {
  columnForField,
  fromDraft,
  newColumnKey,
  plannedKey,
  primaryKeyOf,
  referenceColumnName,
  referenceValue,
  suggestedName,
  toDraft,
  toSqlName,
  withPrimaryKey,
  type ColumnDraft,
  type ReferenceTarget,
} from "./model";

type Field = DataTypeResponse["fields"][number];
type Column = Omit<ColumnDraft, "id">;

/** What one field of a data type becomes: a column, a foreign-key column, a table of its own, a join table, or JSON. */
export type FieldPlan =
  | { kind: "column" | "json" | "list"; field: Field; column: Column }
  | { kind: "reference"; field: Field; column: Column; linked: boolean; target?: ReferenceTarget }
  | { kind: "join"; field: Field; target: ReferenceTarget };

type Tables = Pick<TableResponse, "id" | "databaseId" | "name" | "columns">[];

/** The table of the referenced data type, own database first, and its single-column primary key; none when it has no table or a composite key. */
export function findTarget(field: Field, dataTypes: DataTypeResponse[], tables: Tables, databaseId: string): ReferenceTarget | undefined {
  const dataType = field.isReference ? dataTypes.find((each) => each.name === field.type) : undefined;
  if (!dataType) return undefined;
  const candidates = tables.filter((table) => toSqlName(table.name) === toSqlName(dataType.name));
  const table = candidates.find((each) => each.databaseId === databaseId) ?? candidates[0];
  const key = table ? primaryKeyOf(table) : [];
  const column = key.length === 1 ? table!.columns.find((each) => each.name === key[0]) : undefined;
  return column ? { tableName: table!.name, tableId: table!.id, keyId: column.id, keyName: column.name, keyType: column.type } : undefined;
}

// A single reference whose table does not exist yet (a loop or a self-reference): a plain key column the editor offers to link.
function unlinkedReference(field: Field, dataType: DataTypeResponse | undefined): Column | undefined {
  if (!field.isReference || field.isArray || !dataType) return undefined;
  return { ...columnForField({ ...field, isReference: false }), name: referenceColumnName(field.name), type: plannedKey(dataType).type, reference: "" };
}

/** Every field of a data type with what it becomes, given the tables that exist now. */
export function planFields(dataType: DataTypeResponse, dataTypes: DataTypeResponse[], tables: Tables, databaseId: string, enums: EnumResponse[] = []): FieldPlan[] {
  return dataType.fields.map((field): FieldPlan => {
    const target = findTarget(field, dataTypes, tables, databaseId);
    if (target && field.isArray) return { kind: "join", field, target };
    if (target) return { kind: "reference", field, column: columnForField(field, target), linked: true, target };
    const unlinked = unlinkedReference(field, dataTypes.find((each) => each.name === field.type));
    if (unlinked) return { kind: "reference", field, column: unlinked, linked: false };
    const column = columnForField(field, undefined, enums);
    if (field.isReference) return { kind: "json", field, column };
    return { kind: field.isArray ? "list" : "column", field, column };
  });
}

const staysInTable = (plan: FieldPlan): plan is Extract<FieldPlan, { column: Column }> => plan.kind !== "join" && plan.kind !== "list";

/** The table body of one data type: the fields it keeps as columns, the rest left to listTablesFor. `skipped` are unticked field names. */
export function tableForDataType(
  dataType: DataTypeResponse,
  name: string,
  skipped: string[],
  databaseId: string,
  tables: TableResponse[],
  dataTypes: DataTypeResponse[],
  enums: EnumResponse[] = [],
): TableBody {
  const columns = planFields(dataType, dataTypes, tables, databaseId, enums)
    .filter((plan) => !skipped.includes(plan.field.name) && staysInTable(plan))
    .map((plan) => ({ ...(plan as Extract<FieldPlan, { column: Column }>).column, id: newColumnKey() }));
  return fromDraft({ name, description: "", columns: withPrimaryKey(columns), onDelete: {}, indexes: [] }, tables, databaseId);
}

/** A whole data type as a new table, named after the type; references to existing tables become foreign keys. */
export function tableFromDataType(dataType: DataTypeResponse, databaseId: string, tables: TableResponse[], dataTypes: DataTypeResponse[] = [], enums: EnumResponse[] = []): TableBody {
  return tableForDataType(dataType, suggestedName(dataType.name, databaseId, tables), [], databaseId, tables, dataTypes, enums);
}

/** The join table of a list of references: both keys together are its key, both are removed with their row. */
function joinTable(owner: Tables[number], target: ReferenceTarget, field: Field, name: string): CreateTableRequest {
  const ownerKey = owner.columns.find((column) => column.primaryKey)!;
  const ownColumn = `${owner.name}_${ownerKey.name}`.slice(0, 63);
  const named = `${target.tableName}_${target.keyName}`.slice(0, 63);
  const otherColumn = named === ownColumn ? `${toSqlName(field.name)}_${target.keyName}`.slice(0, 63) : named;
  const ownId = newColumnKey();
  const otherId = newColumnKey();
  return {
    name,
    description: null,
    databaseId: owner.databaseId,
    columns: [
      { id: ownId, name: ownColumn, type: ownerKey.type, primaryKey: true },
      { id: otherId, name: otherColumn, type: target.keyType, primaryKey: true },
    ],
    foreignKeys: [
      { columnIds: [ownId], targetTableId: owner.id, targetColumnIds: [ownerKey.id], onDelete: "Cascade" },
      { columnIds: [otherId], targetTableId: target.tableId, targetColumnIds: [target.keyId], onDelete: "Cascade" },
    ],
  };
}

/** The tables the list fields of a data type move into: one per list of values, one join table per list of references. Each name counts the ones before it as taken. */
export function listTablesFor(owner: Tables[number], dataType: DataTypeResponse, tables: Tables, dataTypes: DataTypeResponse[], skipped: string[] = []): CreateTableRequest[] {
  const bodies: CreateTableRequest[] = [];
  for (const plan of planFields(dataType, dataTypes, [...tables, owner], owner.databaseId)) {
    if (skipped.includes(plan.field.name)) continue;
    const taken = [...tables, ...bodies];
    if (plan.kind === "list") {
      const name = suggestedName(`${owner.name}_${plan.column.name}`, owner.databaseId, taken);
      bodies.push(extractedTable(owner, { name: plan.column.name, type: plan.column.type }, name));
    }
    if (plan.kind === "join") bodies.push(joinTable(owner, plan.target, plan.field, suggestedName(`${owner.name}_${plan.target.tableName}`, owner.databaseId, taken)));
  }
  return bodies;
}

/** The picked data types plus every data type they reference that has no table yet, targets first. A loop is cut where it closes. */
export function orderWithTargets(picked: DataTypeResponse[], dataTypes: DataTypeResponse[], tables: Pick<TableResponse, "name">[]): { ordered: DataTypeResponse[]; neededBy: Map<string, string[]> } {
  const stored = new Set(tables.map((table) => toSqlName(table.name)));
  const byName = new Map(dataTypes.map((each) => [each.name, each]));
  const ordered: DataTypeResponse[] = [];
  const neededBy = new Map<string, string[]>();
  const done = new Set<string>();
  const visiting = new Set<string>();
  const visit = (dataType: DataTypeResponse): void => {
    if (done.has(dataType.id) || visiting.has(dataType.id)) return;
    visiting.add(dataType.id);
    for (const field of dataType.fields) {
      const target = field.isReference ? byName.get(field.type) : undefined;
      if (!target || target.id === dataType.id || stored.has(toSqlName(target.name))) continue;
      neededBy.set(target.id, [...new Set([...(neededBy.get(target.id) ?? []), dataType.name])]);
      visit(target);
    }
    visiting.delete(dataType.id);
    done.add(dataType.id);
    ordered.push(dataType);
  };
  picked.forEach(visit);
  return { ordered, neededBy };
}

/** The updates that link the unlinked key columns of just-created tables, now that a loop or self-reference has its target table. */
export function listLinkUpdates(
  mains: { table: TableResponse; dataType: DataTypeResponse }[],
  dataTypes: DataTypeResponse[],
  tables: TableResponse[],
): { id: string; data: TableBody }[] {
  const updates: { id: string; data: TableBody }[] = [];
  for (const { table, dataType } of mains) {
    if (!dataType.fields.some((field) => field.isReference && !field.isArray)) continue;
    const draft = toDraft(table);
    let changed = false;
    for (const field of dataType.fields) {
      if (!field.isReference || field.isArray) continue;
      const column = draft.columns.find((each) => each.name === referenceColumnName(field.name));
      const target = findTarget(field, dataTypes, tables, table.databaseId);
      if (!column || column.reference !== "" || !target || target.keyType !== column.type) continue;
      column.reference = referenceValue(target.tableId, target.keyId);
      changed = true;
    }
    if (changed) updates.push({ id: table.id, data: fromDraft(draft, tables, table.databaseId) });
  }
  return updates;
}
