import { translate } from "@/i18n";
import type { ColumnType, CreateTableRequest, TableColumn, TableDesignHint, TableResponse } from "@core/schemas/table";
import { newColumnKey } from "./model";

export type DesignHintKind = TableDesignHint["kind"];
/** Plain text, or a table/column name the panel sets in bold. */
export type HintPart = string | { name: string };
/** One change with one obvious result; a hint lists every one that applies and hints without any stay advice. */
export type DesignFix =
  | { kind: "set-type"; column: string; type: ColumnType }
  | { kind: "drop-column"; column: string }
  | { kind: "set-reference"; column: string; targetTableId: string; targetColumn: string; target: string }
  | { kind: "create-reference-table"; column: string; table: string; keyType: ColumnType }
  | { kind: "extract-list"; column: string; table: string }
  | { kind: "set-enum"; column: string; enumId: string };
export type DesignHint = { kind: DesignHintKind; tableId: string; column: string; parts: HintPart[]; fixes: DesignFix[] };

// A <name>…</name> pair in a translated hint: the table or column name the panel sets in bold.
const NAME_TAG = /<name>(.*?)<\/name>/g;
const partsOf = (text: string): HintPart[] =>
  text.split(NAME_TAG).flatMap((piece, index): HintPart[] => (index % 2 === 1 ? [{ name: piece }] : piece ? [piece] : []));

// The server names the case by kind and params; a type-smell carries a type only when the name asks for yes/no.
const MESSAGE_KEYS = { "repeating-group": "hint.repeating", "copied-value": "hint.copied", "unrelated-duplicate": "hint.duplicate", "unlinked-enum": "hint.enum" } as const;
const messageKeyOf = (hint: TableDesignHint) => {
  if (hint.kind !== "type-smell") return MESSAGE_KEYS[hint.kind];
  return hint.params.type === undefined ? "hint.reference" : "hint.flag";
};

function toDesignFix(fix: TableDesignHint["fixes"][number]): DesignFix {
  if (fix.kind === "set-reference") {
    return { kind: fix.kind, column: fix.column, targetTableId: fix.targetTableId, targetColumn: fix.targetColumn, target: `${fix.targetTableName}.${fix.targetColumn}` };
  }
  if (fix.kind === "set-enum") return { kind: fix.kind, column: fix.column, enumId: fix.enumId };
  return fix;
}

/** The server's hint with its sentence in the person's language and its fixes in the editor's terms. */
export function toDesignHint(hint: TableDesignHint): DesignHint {
  return { kind: hint.kind, tableId: hint.tableId, column: hint.column, parts: partsOf(translate("table", messageKeyOf(hint), hint.params)), fixes: hint.fixes.map(toDesignFix) };
}

/** The table a list column moves into: one row per value, keyed by the owner and the value, removed with the owner. */
export function extractedTable(owner: Pick<TableResponse, "id" | "name" | "databaseId" | "columns">, column: Pick<TableColumn, "name" | "type">, name: string): CreateTableRequest {
  const key = owner.columns.find((each) => each.primaryKey)!;
  const ownerColumn = `${owner.name}_${key.name}`.slice(0, 63);
  const ownerColumnId = newColumnKey();
  return {
    name,
    description: null,
    databaseId: owner.databaseId,
    columns: [
      { id: ownerColumnId, name: ownerColumn, type: key.type, primaryKey: true },
      { id: newColumnKey(), name: column.name, type: column.type, primaryKey: true },
    ],
    foreignKeys: [{ columnIds: [ownerColumnId], targetTableId: owner.id, targetColumnIds: [key.id], onDelete: "Cascade" }],
  };
}
