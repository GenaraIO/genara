import type { DataTypeResponse } from "@/features/data-type";
import type { EndpointResponse } from "@/features/endpoint";
import { endpointTypeIds } from "./endpoints";
import { translate } from "@/i18n";

export type TypeRow = {
  dataType: DataTypeResponse;
  preview: string;
  fieldCount: number;
  usedIn: number;
  sharedWith: number;
};

function countUsage(endpoints: EndpointResponse[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const endpoint of endpoints) {
    for (const id of new Set(endpointTypeIds(endpoint))) {
      usage.set(id, (usage.get(id) ?? 0) + 1);
    }
  }
  return usage;
}

function toTypeRow(dataType: DataTypeResponse, usedIn: number, otherServices: string[]): TypeRow {
  return {
    dataType,
    preview: dataType.fields.map((field) => field.name).join(", "),
    fieldCount: dataType.fields.length,
    usedIn,
    sharedWith: otherServices.length,
  };
}

export function typeRows(
  dataTypes: DataTypeResponse[],
  endpoints: EndpointResponse[],
  references: Record<string, string[]>,
  serviceName: string,
): TypeRow[] {
  const usage = countUsage(endpoints);
  const otherServicesOf = (id: string) => (references[id] ?? []).filter((name) => name !== serviceName);

  return dataTypes
    .filter((dataType) => usage.has(dataType.id))
    .map((dataType) => toTypeRow(dataType, usage.get(dataType.id) ?? 0, otherServicesOf(dataType.id)))
    .sort((a, b) => a.dataType.name.localeCompare(b.dataType.name));
}

export const typeSource = (row: TypeRow): string =>
  row.sharedWith === 0
    ? translate("serviceDetail", "type.onlyHere")
    : translate("serviceDetail", "type.sharedWith", { count: row.sharedWith });
