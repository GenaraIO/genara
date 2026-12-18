import type { EndpointRow } from "./endpoints";
import type { EventRow } from "./events";
import type { VariableRow } from "./variables";

export type PluginUpdate = { pluginId: string; name: string; version: string };

export type AttentionItem =
  | { kind: "variable"; key: string }
  | { kind: "variables"; count: number }
  | { kind: "descriptions"; count: number }
  | ({ kind: "plugin" } & PluginUpdate)
  | { kind: "events"; count: number };

type AttentionInput = {
  variables: VariableRow[];
  endpoints: EndpointRow[];
  events: EventRow[];
  pluginUpdates: PluginUpdate[];
};

function missingVariables(variables: VariableRow[]): AttentionItem[] {
  const missing = variables.filter((row) => row.missing);
  if (missing.length === 0) return [];
  if (missing.length === 1) return [{ kind: "variable", key: missing[0]!.variable.key }];
  return [{ kind: "variables", count: missing.length }];
}

function undescribedEndpoints(endpoints: EndpointRow[]): AttentionItem[] {
  const count = endpoints.filter((row) => !row.described).length;
  return count > 0 ? [{ kind: "descriptions", count }] : [];
}

function silentEvents(events: EventRow[]): AttentionItem[] {
  const count = events.filter((row) => row.subscribers === 0).length;
  return count > 0 ? [{ kind: "events", count }] : [];
}

export const attentionItems = (input: AttentionInput): AttentionItem[] => [
  ...missingVariables(input.variables),
  ...undescribedEndpoints(input.endpoints),
  ...input.pluginUpdates.map((update): AttentionItem => ({ kind: "plugin", ...update })),
  ...silentEvents(input.events),
];
