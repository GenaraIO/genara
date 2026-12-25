import { COLUMN_WIDTH, ROW_HEIGHT } from "@genara-io/model";
import { ELEMENT_SIZE, layoutGraph, type Layout } from "@/features/connection/graph/layout";
import type { FlowGraph } from "./doc";

/** The room a sign on a line into a database takes: what it may do there. */
const ACCESS_SIGN = 84;

const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1);

/** The places the connections graph would give the cards of a flow, and its lines around them. The same flow always gives the same picture. */
export function arrangeFlow({ nodes, edges }: FlowGraph): Layout {
  const types = new Map(nodes.map((node) => [node.key, node.ref.type]));
  return layoutGraph(
    [...nodes].sort(byKey).map(({ key }) => ({ id: key, ...ELEMENT_SIZE })),
    [...edges]
      .sort(byKey)
      .filter((edge) => edge.fromNode !== edge.toNode)
      .map(({ key, fromNode, toNode }) => ({ id: key, a: fromNode, b: toNode, label: types.get(toNode) === "database" ? ACCESS_SIGN : 0 })),
  );
}

/** Nobody has moved anything yet: every card still stands on the grid the server places new ones on. */
export const isUntouched = ({ nodes }: FlowGraph): boolean => nodes.every(({ position }) => position.x % COLUMN_WIDTH === 0 && position.y % ROW_HEIGHT === 0);
