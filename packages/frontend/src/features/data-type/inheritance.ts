import {
  detectInheritanceCycle,
  resolveInheritedFields,
  type InheritedField,
  type ResolvedInheritance,
  type ShadowedField,
} from "@genara-io/model";
import type { DataTypeResponse, DataTypeResponseField } from "@core/schemas/data-type";
import type { PrefilledField } from "./types";

export type InheritedFieldRow = {
  field: PrefilledField;
  declaredIn: string;
  declaredInName: string;
  via: string;
  status: "used" | "notUsed";
  conflict?: { otherTypeName: string; otherType: string; winnerName: string };
};

export type InheritanceView = {
  groups: { dataTypeId: string; name: string; rows: InheritedFieldRow[] }[];
  usedFields: PrefilledField[];
  countsByBase: { dataTypeId: string; name: string; count: number }[];
  conflictCount: number;
};

type InheritanceInput = {
  dataTypeId?: string;
  baseTypeIds: string[];
  ownFields: PrefilledField[];
  dataTypes: DataTypeResponse[];
};

// Saved ids are UUIDs (or "mock-dt-…"), so a NUL-prefixed id can never name one of them.
const NEW_TYPE_ID = "\u0000new-data-type";

const buildPrefilledField = (field: DataTypeResponseField): PrefilledField => ({
  name: field.name,
  type: field.type,
  isRequired: field.isRequired,
  ...(field.isNullable ? { isNullable: true } : {}),
  isArray: field.isArray,
  ...(field.description ? { description: field.description } : {}),
  ...(field.constraints ? { constraints: field.constraints } : {}),
  ...(field.typePlugin ? { typePlugin: field.typePlugin } : {}),
  ...(field.enumId ? { enumId: field.enumId, enumValues: field.enumValues ?? undefined } : {}),
  ...(field.ruleSetId ? { ruleSetId: field.ruleSetId } : {}),
});

// The form's own state stands in for the saved copy of the type being edited.
function resolveFor(input: InheritanceInput, selfId: string): ResolvedInheritance<PrefilledField> {
  const byId = new Map(input.dataTypes.map((dataType) => [dataType.id, dataType]));
  return resolveInheritedFields<PrefilledField>(selfId, {
    readFields: (id) =>
      id === selfId ? input.ownFields : (byId.get(id)?.fields.map(buildPrefilledField) ?? []),
    readBases: (id) => (id === selfId ? input.baseTypeIds : (byId.get(id)?.baseTypeIds ?? [])),
  });
}

type NameLookup = (id: string) => string;

const createNameLookup = (dataTypes: DataTypeResponse[]): NameLookup => {
  const names = new Map(dataTypes.map((dataType) => [dataType.id, dataType.name]));
  return (id) => names.get(id) ?? id;
};

const buildRow = (
  entry: InheritedField<PrefilledField>,
  status: InheritedFieldRow["status"],
  readName: NameLookup,
): InheritedFieldRow => ({
  field: entry.field,
  declaredIn: entry.declaredIn,
  declaredInName: readName(entry.declaredIn),
  via: entry.via,
  status,
});

// A lower base that loses the name with a different type marks the row that wins it.
function markConflicts(used: InheritedFieldRow[], shadowed: ShadowedField<PrefilledField>[], readName: NameLookup) {
  for (const loser of shadowed) {
    const { winner } = loser;
    if (!loser.isConflict || winner.kind !== "inherited") continue;
    const row = used.find((candidate) => candidate.field.name === loser.field.name && candidate.declaredIn === winner.declaredIn);
    if (!row || row.conflict) continue;
    row.conflict = {
      otherTypeName: readName(loser.declaredIn),
      otherType: loser.field.type,
      winnerName: readName(winner.via),
    };
  }
}

function groupRows(rows: InheritedFieldRow[]): InheritanceView["groups"] {
  const groups = new Map<string, InheritanceView["groups"][number]>();
  for (const row of rows) {
    const group = groups.get(row.declaredIn) ?? { dataTypeId: row.declaredIn, name: row.declaredInName, rows: [] };
    group.rows.push(row);
    groups.set(row.declaredIn, group);
  }
  return [...groups.values()];
}

/** Everything the editor shows about inherited fields, resolved by the spec's one inheritance rule. */
export function buildInheritanceView(input: InheritanceInput): InheritanceView {
  const readName = createNameLookup(input.dataTypes);
  const known = new Set(input.dataTypes.map((dataType) => dataType.id));
  const { inherited, shadowed } = resolveFor(input, input.dataTypeId ?? NEW_TYPE_ID);

  const used = inherited.map((entry) => buildRow(entry, "used", readName));
  const notUsed = shadowed.map((entry) => buildRow(entry, "notUsed", readName));
  markConflicts(used, shadowed, readName);

  return {
    groups: groupRows([...used, ...notUsed]),
    usedFields: used.map((row) => row.field),
    countsByBase: input.baseTypeIds
      .filter((id) => known.has(id))
      .map((id) => ({ dataTypeId: id, name: readName(id), count: used.filter((row) => row.via === id).length })),
    conflictCount: used.filter((row) => row.conflict).length,
  };
}

/** The names of the bases that still exist, highest priority first. */
export function pickBaseNames(baseTypeIds: string[], dataTypes: DataTypeResponse[]): string[] {
  return baseTypeIds.flatMap((id) => dataTypes.find((dataType) => dataType.id === id)?.name ?? []);
}

/** The types that can still be added as a base: not the type itself, not twice, and never into a cycle. */
export function findSelectableBases(
  dataTypeId: string | undefined,
  baseTypeIds: string[],
  dataTypes: DataTypeResponse[],
): DataTypeResponse[] {
  const chosen = new Set(baseTypeIds);
  const readBases = (id: string) => dataTypes.find((dataType) => dataType.id === id)?.baseTypeIds ?? [];
  return dataTypes.filter((candidate) => {
    if (candidate.id === dataTypeId || chosen.has(candidate.id)) return false;
    // A new type is nobody's base yet, so it cannot close a cycle.
    return !dataTypeId || !detectInheritanceCycle(dataTypeId, [candidate.id], readBases);
  });
}
