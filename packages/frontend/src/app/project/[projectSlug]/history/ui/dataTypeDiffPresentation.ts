import type { DiffLine, FieldDiff } from "@/features/project";
import { toDiffLines } from "./historyPresentation";
import { FieldResponse } from "@core/schemas/data-type";
import { verbLabel, type TypeNameResolver } from "./endpointDiffPresentation";
import { translate } from "@/i18n";

type RawDataTypeField = Omit<FieldResponse, "createdAt" | "updatedAt">;

export type DataTypeDiffLine = {
  kind: "add" | "remove" | "change";
  text: string;
  label: string;
};

export type DataTypeDiff = {
  lines: DataTypeDiffLine[];
};

function resolveFieldType(field: RawDataTypeField, resolve: TypeNameResolver): string {
  if (field.isPredefinedDataType) return (field.dataTypeId ?? "").toLowerCase();
  return field.dataTypeId ? resolve(field.dataTypeId) : "";
}

function fieldSignature(field: RawDataTypeField, resolve: TypeNameResolver): string {
  const type = resolveFieldType(field, resolve) || translate("history", "diff.unknown");
  return field.isArray ? `${type}[]` : type;
}

function fieldKey(field: RawDataTypeField, index: number): string {
  return field.id ?? field.name ?? `field-${index}`;
}

function diffFieldProps(
  before: RawDataTypeField,
  after: RawDataTypeField,
  resolve: TypeNameResolver,
): DiffLine[] {
  const lines: DiffLine[] = [];

  if ((before.name ?? "") !== (after.name ?? "")) {
    lines.push({ kind: "change", field: "name", from: before.name ?? "", to: after.name ?? "" });
  }

  const beforeType = resolveFieldType(before, resolve);
  const afterType = resolveFieldType(after, resolve);
  if (beforeType !== afterType) {
    lines.push({ kind: "change", field: "type", from: beforeType, to: afterType });
  }

  if (Boolean(before.isRequired) !== Boolean(after.isRequired)) {
    lines.push({
      kind: "change",
      field: "required",
      from: translate("history", before.isRequired ? "diff.required" : "diff.optional"),
      to: translate("history", after.isRequired ? "diff.required" : "diff.optional"),
    });
  }

  if (Boolean(before.isNullable) !== Boolean(after.isNullable)) {
    lines.push({
      kind: "change",
      field: "nullable",
      from: translate("history", before.isNullable ? "diff.nullable" : "diff.notNullable"),
      to: translate("history", after.isNullable ? "diff.nullable" : "diff.notNullable"),
    });
  }

  if (Boolean(before.isArray) !== Boolean(after.isArray)) {
    lines.push({
      kind: "change",
      field: "array",
      from: translate("history", before.isArray ? "diff.list" : "diff.single"),
      to: translate("history", after.isArray ? "diff.list" : "diff.single"),
    });
  }

  if ((before.description ?? "") !== (after.description ?? "")) {
    lines.push({
      kind: "change",
      field: "description",
      from: before.description ?? "",
      to: after.description ?? "",
    });
  }

  return lines;
}

function diffLineText(line: DiffLine): string {
  if (line.kind === "change") return `${line.field}: ${line.from} → ${line.to}`;
  if (line.kind === "add") return `${line.field}: ${line.to}`;
  return `${line.field}: ${line.from}`;
}

export function toDataTypeDiff(diff: FieldDiff | null, resolve: TypeNameResolver): DataTypeDiff {
  if (!diff) return { lines: [] };

  const { fields, ...rest } = diff;
  const lines: DataTypeDiffLine[] = [];

  for (const line of toDiffLines(rest)) {
    lines.push({ kind: line.kind, text: diffLineText(line), label: verbLabel(line.kind, line.field) });
  }

  if (fields) {
    const before = Array.isArray(fields.from) ? (fields.from as RawDataTypeField[]) : [];
    const after = Array.isArray(fields.to) ? (fields.to as RawDataTypeField[]) : [];

    const beforeByKey = new Map(before.map((field, i) => [fieldKey(field, i), field]));
    const afterByKey = new Map(after.map((field, i) => [fieldKey(field, i), field]));
    const allKeys = new Set([...beforeByKey.keys(), ...afterByKey.keys()]);

    for (const key of allKeys) {
      const before_ = beforeByKey.get(key);
      const after_ = afterByKey.get(key);

      if (!before_ && after_) {
        const name = after_.name ?? key;
        lines.push({
          kind: "add",
          text: `${name}: ${fieldSignature(after_, resolve)}`,
          label: verbLabel("add", translate("history", "diff.field", { name })),
        });
      } else if (before_ && !after_) {
        const name = before_.name ?? key;
        lines.push({
          kind: "remove",
          text: `${name}: ${fieldSignature(before_, resolve)}`,
          label: verbLabel("remove", translate("history", "diff.field", { name })),
        });
      } else if (before_ && after_) {
        const changes = diffFieldProps(before_, after_, resolve);
        if (changes.length > 0) {
          const name = after_.name ?? before_.name ?? key;
          const transitions = changes.map((c) => `${c.from} → ${c.to}`).join(", ");
          lines.push({ kind: "change", text: `${name}: ${transitions}`, label: verbLabel("change", name) });
        }
      }
    }
  }

  return { lines };
}

export function dataTypeDiffSummary(diff: FieldDiff | null, resolve: TypeNameResolver): string {
  return toDataTypeDiff(diff, resolve)
    .lines.map((line) => line.label)
    .join(" · ");
}
