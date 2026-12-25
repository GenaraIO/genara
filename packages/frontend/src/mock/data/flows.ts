import { connectionIdOf, type ElementRef } from "@genara-io/model";
import type { MockConnection, MockFlow } from "@/mock/server/store";

const SLUG = "e-commerce-backend";
const STAMP = "2025-05-01T14:30:00Z";

const world: ElementRef = { type: "actor", id: `${SLUG}-ac-world` };
const signedIn: ElementRef = { type: "actor", id: `${SLUG}-ac-signed-in` };
const endpoint = (id: string): ElementRef => ({ type: "endpoint", id });

const PAIRS: [ElementRef, ElementRef][] = [
  [world, endpoint("mock-ep-010")],
  [world, endpoint("mock-ep-008")],
  [endpoint("mock-ep-008"), endpoint("mock-ep-005")],
  [endpoint("mock-ep-008"), endpoint("mock-ep-012")],
  // In no flow: the connections tab marks it.
  [signedIn, endpoint("mock-ep-009")],
];

const connection = ([from, to]: [ElementRef, ElementRef]): MockConnection => ({ id: connectionIdOf(from, to), from, to, createdAt: STAMP, updatedAt: STAMP });

export const MOCK_CONNECTIONS: Record<string, MockConnection[]> = { [SLUG]: PAIRS.map(connection) };

const NODES = [
  { key: "n-world", ref: world, position: { x: 40, y: 160 } },
  { key: "n-login", ref: endpoint("mock-ep-010"), position: { x: 340, y: 40 } },
  { key: "n-order", ref: endpoint("mock-ep-008"), position: { x: 340, y: 220 } },
  { key: "n-products", ref: endpoint("mock-ep-005"), position: { x: 660, y: 140 } },
  { key: "n-push", ref: endpoint("mock-ep-012"), position: { x: 660, y: 300 } },
];

const edge = (key: string, fromNode: string, toNode: string) => {
  const from = NODES.find((node) => node.key === fromNode)!.ref;
  const to = NODES.find((node) => node.key === toNode)!.ref;
  return { key, connectionId: connectionIdOf(from, to), fromNode, toNode };
};

export const MOCK_FLOWS: Record<string, MockFlow[]> = {
  [SLUG]: [
    {
      id: "mock-flow-001",
      name: "Checkout",
      description: "From a signed-in customer to a placed order and a push notice",
      nodes: NODES,
      edges: [edge("e-1", "n-world", "n-login"), edge("e-2", "n-world", "n-order"), edge("e-3", "n-order", "n-products"), edge("e-4", "n-order", "n-push")],
      version: 1,
      createdAt: "2025-01-20T10:00:00Z",
      updatedAt: STAMP,
    },
  ],
};
