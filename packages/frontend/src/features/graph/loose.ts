import { findUnfinished, SIGNED_IN_ACTOR_NAME, WORLD_ACTOR_NAME, type UnfinishedReason } from "@genara-io/model";
import type { Edge, End, Graph } from "./model";

/** By element key; a service without elements by `service:id`. The command line warns by the same rule. */
export type LooseEnds = ReadonlyMap<string, UnfinishedReason>;

const COMES_WITH_PROJECT = new Set([WORLD_ACTOR_NAME, SIGNED_IN_ACTOR_NAME]);

/** World and Signed in are in every project: not using them says nothing, and nobody can rename them. */
export const isBuiltIn = (end: End): boolean => end.type === "actor" && COMES_WITH_PROJECT.has(end.label);

/** What somebody created and nothing is connected to in the way it is meant for: most likely not thought through yet. */
export const findLoose = (graph: Graph, edges: Pick<Edge, "from" | "to">[]): LooseEnds =>
  findUnfinished({
    elements: [...graph.ends.values()].map((end) => ({ ref: end.ref, builtIn: isBuiltIn(end) })),
    services: graph.services.map((service) => ({ id: service.id, isEmpty: service.elements.length === 0 })),
    connections: edges.map((edge) => ({ from: edge.from.ref, to: edge.to.ref })),
  });
