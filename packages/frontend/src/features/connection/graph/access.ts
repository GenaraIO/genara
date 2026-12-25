import { CONNECTION_TARGETS, pairAllowed } from "@genara-io/model";
import type { ElementTypeName } from "@core/schemas/flow";
import { flowNames, isUnflowed, kindOf, pairKey, workloadLookup, type Edge, type End, type Graph, type LinkKind, type ServiceNode } from "./model";

/** What a pair may do: `on` for a call or an event, a level toward a database; empty is not allowed. */
export type Level = "" | "on" | "read" | "readwrite";
export type By = "caller" | "receiver";

/** Every allowed pair as it would be after a save: the saved connections with the unsaved edits on top. */
export type AccessState = { saved: ReadonlyMap<string, Edge>; edits: Readonly<Record<string, Level>> };

export const savedLevel = (state: AccessState, key: string): Level => {
  const edge = state.saved.get(key);
  return edge ? (edge.access ?? "on") : "";
};
export const levelOf = (state: AccessState, key: string): Level => state.edits[key] ?? savedLevel(state, key);

/** The edits after these pairs got these levels; one back at what is saved is no edit. */
export function applyEdits(state: AccessState, changes: Readonly<Record<string, Level>>): Record<string, Level> {
  const edits = { ...state.edits };
  for (const [key, level] of Object.entries(changes)) {
    if (level === savedLevel(state, key)) delete edits[key];
    else edits[key] = level;
  }
  return edits;
}

/** The keys of the pairs allowed now. */
export function allowedKeys(state: AccessState): string[] {
  const keys = [...state.saved.keys()].filter((key) => levelOf(state, key) !== "");
  return [...keys, ...Object.keys(state.edits).filter((key) => !state.saved.has(key) && state.edits[key] !== "")];
}

/** A saved connection that no flow draws; one not saved yet has no flow to be in. */
export const isUnflowedPair = (state: AccessState, key: string): boolean => {
  const edge = state.saved.get(key);
  return edge !== undefined && levelOf(state, key) !== "" && isUnflowed([edge]);
};

export const splitPair = (key: string): [string, string] => {
  const at = key.indexOf(">");
  return [key.slice(0, at), key.slice(at + 1)];
};

const mayCall = (end: End) => CONNECTION_TARGETS[end.type].length > 0;

export const callersOf = (graph: Graph): End[] => [...graph.ends.values()].filter((end) => mayCall(end));

export const receiversOf = (graph: Graph): End[] => [...graph.ends.values()].filter((end) => end.type !== "actor" && end.type !== "cronJob");

/** A chosen service stands for all its elements, any other choice for itself. */
export type Selection = { key: string; service?: ServiceNode; end?: End; mine: End[] };

export const serviceKey = (id: string): string => `service:${id}`;

export function selectionOf(graph: Graph, key: string): Selection | undefined {
  const service = graph.services.find((entry) => serviceKey(entry.id) === key);
  if (service) return { key, service, mine: service.elements };
  const end = graph.ends.get(key);
  return end ? { key, end, mine: [end] } : undefined;
}

export type TreeRow = { key: string; count: number } & ({ type: "service"; service: ServiceNode; elements: { key: string; count: number; end: End }[] } | { type: "end"; end: End });
export type TreeSection = { id: "callers" | "services" | "event" | "database" | "externalTool"; rows: TreeRow[] };

/** The left list: every element that can stand at this side, with how many connections it has there. */
export function buildTree(graph: Graph, state: AccessState, by: By, options: { query: string; onlyUnflowed: boolean }): TreeSection[] {
  const counts = new Map<string, number>();
  for (const key of allowedKeys(state)) {
    if (options.onlyUnflowed && !isUnflowedPair(state, key)) continue;
    const own = splitPair(key)[by === "caller" ? 0 : 1];
    counts.set(own, (counts.get(own) ?? 0) + 1);
  }
  const needle = options.query.trim().toLowerCase();
  const count = (end: End) => counts.get(end.key) ?? 0;
  const matches = (name: string) => name.toLowerCase().includes(needle);
  const shown = (end: End) => (!options.onlyUnflowed || count(end) > 0) && matches(end.label);
  const section = (id: TreeSection["id"], ends: End[]): TreeSection => ({ id, rows: ends.filter(shown).map((end) => ({ key: end.key, count: count(end), type: "end", end })) });
  const services: TreeRow[] = graph.services.flatMap((service) => {
    const elements = service.elements
      .filter((end) => shown(end) || (matches(service.name) && (!options.onlyUnflowed || count(end) > 0)))
      .map((end) => ({ key: end.key, count: count(end), end }));
    // A service without endpoints and functions has nothing to allow.
    return elements.length === 0 ? [] : [{ key: serviceKey(service.id), count: service.elements.reduce((sum, end) => sum + count(end), 0), type: "service" as const, service, elements }];
  });
  const { actor, cronJob, externalTool, event, database } = graph.outside;
  const sections =
    by === "caller"
      ? [section("callers", [...actor, ...cronJob, ...externalTool]), { id: "services" as const, rows: services }, section("event", event)]
      : [{ id: "services" as const, rows: services }, section("event", event), section("database", database), section("externalTool", [...externalTool, ...graph.toolOperations])];
  return sections.filter((entry) => entry.rows.length > 0);
}

export type AccessRow = {
  other: End;
  kind: LinkKind;
  /** The elements of the choice that are allowed with it, and all that could be. */
  allowed: End[];
  possible: End[];
  level: Level;
  flows: string[];
  unflowed: boolean;
  /** Something about this row is not saved. */
  changed: boolean;
  /** Allowed only by an unsaved edit. */
  fresh: boolean;
};
export type AccessGroup = {
  id: string;
  service?: ServiceNode;
  type?: ElementTypeName;
  /** How many of this kind are allowed, of how many, whatever the search shows. */
  allowed: number;
  total: number;
  rows: AccessRow[];
};

export type AccessFilter = { query: string; type: ElementTypeName | "all"; onlyAllowed: boolean; onlyUnflowed: boolean };

export const keyFor = (by: By, own: Pick<End, "key">, other: Pick<End, "key">): string => (by === "caller" ? pairKey(own, other) : pairKey(other, own));

const ALL_TYPES = Object.keys(CONNECTION_TARGETS) as ElementTypeName[];

/** The kinds that something of the choice could be connected with on the other side. */
export const partnersOf = (by: By, selection: Selection): ElementTypeName[] =>
  ALL_TYPES.filter((type) => selection.mine.some((own) => (by === "caller" ? pairAllowed(own.type, type) : pairAllowed(type, own.type))));

const HIGHEST: Record<Level, number> = { "": 0, on: 1, read: 1, readwrite: 2 };

/** The right list: every element the choice could be connected with, by service or kind; what is allowed stands first. */
export function buildAccess(graph: Graph, state: AccessState, by: By, selection: Selection, filter: AccessFilter): { groups: AccessGroup[]; allowed: number; total: number; types: Map<ElementTypeName, number> } {
  const workloadOf = workloadLookup(graph);
  const services = new Map(graph.services.map((service) => [service.id, service]));
  const needle = filter.query.trim().toLowerCase();
  const types = new Map<ElementTypeName, number>();
  const groups = new Map<string, AccessGroup & { before: boolean }>();
  let allowedTotal = 0;
  let total = 0;
  for (const other of by === "caller" ? receiversOf(graph) : callersOf(graph)) {
    const possible = selection.mine.filter((own) => own.key !== other.key && (by === "caller" ? pairAllowed(own.type, other.type) : pairAllowed(other.type, own.type)));
    if (possible.length === 0) continue;
    const keys = possible.map((own) => keyFor(by, own, other));
    const allowed = possible.filter((_, i) => levelOf(state, keys[i]!) !== "");
    total += 1;
    if (allowed.length > 0) allowedTotal += 1;
    types.set(other.type, (types.get(other.type) ?? 0) + 1);
    if (filter.type !== "all" && other.type !== filter.type) continue;

    const service = other.serviceId ? services.get(other.serviceId) : undefined;
    const id = service?.id ?? other.type;
    const group = groups.get(id) ?? { id, ...(service ? { service } : { type: other.type }), allowed: 0, total: 0, rows: [], before: false };
    groups.set(id, group);
    group.total += 1;
    if (allowed.length > 0) group.allowed += 1;
    // The order follows what is saved, so nothing jumps on a tick.
    const wasAllowed = keys.some((key) => state.saved.has(key));
    if (wasAllowed) group.before = true;

    if (filter.onlyAllowed && allowed.length === 0 && !wasAllowed) continue;
    if (filter.onlyUnflowed && !keys.some((key) => isUnflowedPair(state, key))) continue;
    if (needle && !`${other.label} ${service?.name ?? other.detail ?? ""}`.toLowerCase().includes(needle)) continue;
    const edges = keys.flatMap((key) => (levelOf(state, key) !== "" ? (state.saved.get(key) ?? []) : []));
    group.rows.push({
      other,
      kind: by === "caller" ? kindOf(possible[0]!, other, workloadOf) : kindOf(other, possible[0]!, workloadOf),
      allowed,
      possible,
      level: keys.map((key) => levelOf(state, key)).reduce<Level>((highest, level) => (HIGHEST[level] > HIGHEST[highest] ? level : highest), ""),
      flows: flowNames(edges),
      unflowed: keys.some((key) => isUnflowedPair(state, key)),
      changed: keys.some((key) => key in state.edits),
      fresh: allowed.length > 0 && edges.length < allowed.length,
    });
  }
  const listed = [...groups.values()].filter((group) => group.rows.length > 0);
  return { groups: [...listed.filter((group) => group.before), ...listed.filter((group) => !group.before)].map(({ before: _, ...group }) => group), allowed: allowedTotal, total, types };
}

export type MatrixColumn = { id: string; type: "service" | "event" | "database" | "externalTool"; service?: ServiceNode; end?: End; startsGroup: boolean };
export type MatrixRow = { key: string; type: "service" | "element" | "end"; service?: ServiceNode; end?: End; startsGroup: boolean };
export type MatrixCell = { count: number; kind: LinkKind; level: Level; unflowed: boolean };

/** Who may use what at a glance: callers down, receivers across; a service opens into its elements. */
export function buildMatrix(graph: Graph, state: AccessState, opened: ReadonlySet<string>) {
  const workloadOf = workloadLookup(graph);
  const { actor, cronJob, externalTool, event, database } = graph.outside;
  const columns: MatrixColumn[] = [
    ...graph.services.map((service, i): MatrixColumn => ({ id: serviceKey(service.id), type: "service", service, startsGroup: i > 0 && graph.services[i - 1]!.workloadId !== service.workloadId })),
    ...event.map((end, i): MatrixColumn => ({ id: end.key, type: "event", end, startsGroup: i === 0 })),
    ...database.map((end, i): MatrixColumn => ({ id: end.key, type: "database", end, startsGroup: i === 0 })),
    ...externalTool.map((end, i): MatrixColumn => ({ id: end.key, type: "externalTool", end, startsGroup: i === 0 })),
  ];
  const rows: MatrixRow[] = [
    ...[...actor, ...cronJob, ...externalTool].map((end): MatrixRow => ({ key: end.key, type: "end", end, startsGroup: false })),
    ...graph.services.flatMap((service, i): MatrixRow[] => [
      { key: serviceKey(service.id), type: "service", service, startsGroup: i === 0 },
      ...(opened.has(service.id) ? service.elements.map((end): MatrixRow => ({ key: end.key, type: "element", end, service, startsGroup: false })) : []),
    ]),
    ...event.map((end, i): MatrixRow => ({ key: end.key, type: "end", end, startsGroup: i === 0 })),
  ];
  // One pass over the connections fills the cells; the rest of the grid is empty.
  const cells = new Map<string, MatrixCell>();
  for (const key of allowedKeys(state)) {
    const [fromKey, toKey] = splitPair(key);
    const from = graph.ends.get(fromKey);
    const to = graph.ends.get(toKey);
    if (!from || !to) continue;
    const column = to.serviceId ? serviceKey(to.serviceId) : `${to.type}:${to.ref.id}`;
    const level = levelOf(state, key);
    const unflowed = isUnflowedPair(state, key);
    for (const row of from.serviceId ? [serviceKey(from.serviceId), from.key] : [from.key]) {
      const id = `${row} ${column}`;
      const cell = cells.get(id) ?? { count: 0, kind: kindOf(from, to, workloadOf), level: "", unflowed: false };
      cells.set(id, { count: cell.count + 1, kind: cell.kind, level: HIGHEST[level] > HIGHEST[cell.level] ? level : cell.level, unflowed: cell.unflowed || unflowed });
    }
  }
  const typesOf = (service: ServiceNode | undefined) => [...new Set(service?.elements.map((end) => end.type) ?? [])];
  const possible = (row: MatrixRow, column: MatrixColumn): boolean => {
    const callers = row.end ? [row.end.type] : typesOf(row.service);
    const targets = column.end ? [column.end.type] : typesOf(column.service);
    return callers.some((from) => targets.some((to) => pairAllowed(from, to)));
  };
  const cellOf = (row: MatrixRow, column: MatrixColumn): MatrixCell | undefined => cells.get(`${row.key} ${column.id}`);
  return { columns, rows, cellOf, possible };
}
