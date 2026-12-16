import type { EnvironmentVariable } from "@/features/environment-variable";

export type VariableScope = "overridden" | "inherited";
export type VariableFilter = "all" | VariableScope | "missing";

export type VariableRow = {
  variable: EnvironmentVariable;
  scope: VariableScope;
  value: string | null;
  missing: boolean;
};

function toVariableRow(variable: EnvironmentVariable, serviceId: string): VariableRow {
  const override = variable.overrides[serviceId];
  const value = override ?? variable.value;
  return {
    variable,
    scope: override === undefined ? "inherited" : "overridden",
    value,
    missing: value === null,
  };
}

function overridesFirstThenByKey(a: VariableRow, b: VariableRow): number {
  if (a.scope !== b.scope) return a.scope === "overridden" ? -1 : 1;
  return a.variable.key.localeCompare(b.variable.key);
}

export const serviceVariables = (variables: EnvironmentVariable[], serviceId: string): VariableRow[] =>
  variables
    .filter((variable) => variable.serviceIds.includes(serviceId))
    .map((variable) => toVariableRow(variable, serviceId))
    .sort(overridesFirstThenByKey);

export function matchesVariableFilter(row: VariableRow, filter: VariableFilter): boolean {
  if (filter === "all") return true;
  if (filter === "missing") return row.missing;
  return row.scope === filter;
}
