import { SIGNED_IN_ACTOR_NAME, WORLD_ACTOR_NAME } from "@genara-io/model";
import { serviceKey } from "./access";
import type { Edge, End, Graph } from "./model";

/** Why an element looks unfinished, the longest lists last. An event is half done when only one side of it exists. */
export const LOOSE = ["actor", "cronJob", "event", "unheard", "unsent", "database", "externalTool", "service", "function", "endpoint"] as const;
export type Loose = (typeof LOOSE)[number];

/** By element key; a service without elements by `service:id`. */
export type LooseEnds = ReadonlyMap<string, Loose>;

const COMES_WITH_PROJECT = new Set([WORLD_ACTOR_NAME, SIGNED_IN_ACTOR_NAME]);

/** World and Signed in are in every project: not using them says nothing, and nobody can rename them. */
export const isBuiltIn = (end: End): boolean => end.type === "actor" && COMES_WITH_PROJECT.has(end.label);

/** What somebody created and nothing is connected to in the way it is meant for: most likely not thought through yet. */
export function findLoose(graph: Graph, edges: Pick<Edge, "from" | "to">[]): LooseEnds {
  const calls = new Set(edges.map((edge) => edge.from.key));
  const called = new Set(edges.map((edge) => edge.to.key));
  const tools = new Set(edges.flatMap((edge) => [edge.from, edge.to]).flatMap((end) => (end.type === "externalTool" ? [end.ref.id] : [])));
  const reasonOf = (end: End): Loose | undefined => {
    const [from, to] = [calls.has(end.key), called.has(end.key)];
    switch (end.type) {
      case "endpoint":
      case "function":
      case "database":
        return to ? undefined : end.type;
      case "actor":
        return from || isBuiltIn(end) ? undefined : "actor";
      case "cronJob":
        return from ? undefined : "cronJob";
      case "externalTool":
        return tools.has(end.ref.id) ? undefined : "externalTool";
      case "event":
        return from && to ? undefined : from ? "unsent" : to ? "unheard" : "event";
    }
  };
  const loose = new Map<string, Loose>();
  for (const service of graph.services) if (service.elements.length === 0) loose.set(serviceKey(service.id), "service");
  for (const end of graph.ends.values()) {
    const reason = reasonOf(end);
    if (reason) loose.set(end.key, reason);
  }
  return loose;
}
