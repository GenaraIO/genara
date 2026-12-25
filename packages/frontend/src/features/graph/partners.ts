import { CONNECTION_TARGETS, ELEMENT_TYPES, pairAllowed } from "@genara-io/model";
import type { ElementTypeName } from "@core/schemas/flow";
import { endOf, pairKey, type Edge, type End, type Graph } from "./model";

/** The side of a card a connection is on: what comes in on its left, what goes out on its right. */
export type Way = "in" | "out";

/** What a new connection starts at: one element, or all of a service, a workload or a tool. */
export type Anchor = { ends: readonly End[]; way: Way };

/** The kinds that may stand at the other end. */
export const partnerTypes = (type: ElementTypeName, way: Way): readonly ElementTypeName[] =>
  way === "out" ? CONNECTION_TARGETS[type] : ELEMENT_TYPES.filter((from) => pairAllowed(from, type));

export const hasWay = (ends: readonly Pick<End, "type">[], way: Way): boolean => ends.some((end) => partnerTypes(end.type, way).length > 0);

export const pairOf = <T>(own: T, other: T, way: Way): { from: T; to: T } => (way === "out" ? { from: own, to: other } : { from: other, to: own });

const fits = (own: End, other: End, way: Way): boolean => {
  const { from, to } = pairOf(own, other, way);
  return own.key !== other.key && pairAllowed(from.type, to.type);
};

export const canPartner = ({ ends, way }: Anchor, other: End): boolean => ends.some((own) => fits(own, other, way));

/** Every pair two groups of elements can be connected in. */
export const pairsBetween = (from: readonly End[], to: readonly End[]): { from: End; to: End }[] => from.flatMap((a) => to.filter((b) => fits(a, b, "out")).map((b) => ({ from: a, to: b })));

/** The elements behind a node of the connections graph: those of a workload, a service or a tool, or the element itself. */
export function endsOfNode(graph: Graph, id: string): readonly End[] {
  const group = graph.workloads.find((entry) => entry.id === id) ?? graph.tools.find((entry) => entry.id === id);
  if (group) return group.services.flatMap((service) => service.elements);
  const service = graph.services.find((entry) => entry.id === id);
  if (service) return service.elements;
  const end = graph.ends.get(id);
  return end ? [end] : [];
}

export type Partner = { end: End; /** A connection between the two is there already. */ connected: boolean };
/** A service, or everything of one kind outside the services; its id is the kind then. */
export type PartnerGroup = { id: string; type: ElementTypeName | "service"; name?: string; partners: Partner[] };

const OPERATION = /^(.*\S)\s*[:/·]\s*([A-Za-z0-9][A-Za-z0-9_-]{0,59})$/;

/** `Stripe:charge` names one operation of a tool, also one no connection uses yet. */
function namedOperations(graph: Graph, query: string): End[] {
  const [, tool, endpointKey] = OPERATION.exec(query) ?? [];
  if (!tool || !endpointKey) return [];
  return graph.outside.externalTool.flatMap((end) => (end.label.toLowerCase().includes(tool.toLowerCase()) ? (endOf(graph, { type: "externalTool", id: end.ref.id, endpointKey }) ?? []) : []));
}

type Options = { anchor?: Anchor; query?: string; /** Leaves out what is connected with everything of the anchor already. */ onlyNew?: boolean };

/** What can be connected with the anchor, or everything without one: by service, then by kind. What it already talks to comes first. */
export function partnerGroups(graph: Graph, edges: readonly Pick<Edge, "from" | "to">[], { anchor, query = "", onlyNew = false }: Options): PartnerGroup[] {
  const known = new Set(edges.map(({ from, to }) => pairKey(from, to)));
  const isConnected = (own: End, other: End) => {
    const { from, to } = pairOf(own, other, anchor!.way);
    return known.has(pairKey(from, to));
  };
  const needle = query.trim().toLowerCase();
  const operations = new Map([...graph.toolOperations, ...namedOperations(graph, query.trim())].map((end) => [end.key, end]));
  const { actor, cronJob, event, database, externalTool } = graph.outside;
  const all: { id: string; type: PartnerGroup["type"]; name?: string; ends: End[] }[] = [
    ...graph.services.map((service) => ({ id: service.id, type: "service" as const, name: service.name, ends: service.elements })),
    { id: "event", type: "event", ends: event },
    { id: "database", type: "database", ends: database },
    { id: "externalTool", type: "externalTool", ends: [...externalTool, ...operations.values()] },
    { id: "cronJob", type: "cronJob", ends: cronJob },
    { id: "actor", type: "actor", ends: actor },
  ];
  const groups = all.flatMap(({ ends, ...group }): PartnerGroup[] => {
    const whole = needle !== "" && (group.name ?? "").toLowerCase().includes(needle);
    const partners = ends.flatMap((end): Partner[] => {
      if (needle && !whole && !end.label.toLowerCase().includes(needle) && !(operations.has(end.key) && OPERATION.test(query.trim()))) return [];
      if (!anchor) return [{ end, connected: false }];
      const fitting = anchor.ends.filter((own) => fits(own, end, anchor.way));
      if (fitting.length === 0) return [];
      const connected = fitting.filter((own) => isConnected(own, end)).length;
      return onlyNew && connected === fitting.length ? [] : [{ end, connected: connected > 0 }];
    });
    return partners.length > 0 ? [{ ...group, partners: partners.sort((a, b) => Number(b.connected) - Number(a.connected)) }] : [];
  });
  return groups.sort((a, b) => Number(b.partners[0]!.connected) - Number(a.partners[0]!.connected));
}
