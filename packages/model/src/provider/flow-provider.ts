import type { ElementRef, Flow, ProjectSpecification } from "@/types/index.js";
import { placeMissingPositions, refKey, sameRef } from "@/types/index.js";
import type { ConnectionProvider } from "./connection-provider.js";

/** The flows of a project: readable views that draw connections; they grant nothing themselves. */
export class FlowProvider {
  project: ProjectSpecification;
  connectionProvider: ConnectionProvider;
  constructor(project: ProjectSpecification, connectionProvider: ConnectionProvider) {
    this.project = project;
    this.connectionProvider = connectionProvider;
  }

  list(): Record<string, Flow> {
    return this.project.flows ?? {};
  }

  get(flowId: string): Flow {
    const flow = this.list()[flowId];
    if (!flow) throw new Error(`Flow with ID ${flowId} not found in project`);
    return flow;
  }

  set(flowId: string, flow: Flow): void {
    this.project.flows[flowId] = flow;
  }

  /** Deleting a flow takes no access away: its connections stay. */
  delete(flowId: string): void {
    delete this.project.flows[flowId];
  }

  findByName(searchTerm: string): Record<string, Flow> {
    const filtered: Record<string, Flow> = {};
    for (const [id, flow] of Object.entries(this.list()))
      if (flow.name.toLowerCase().includes(searchTerm.toLowerCase())) filtered[id] = flow;
    return filtered;
  }

  /** The flows that show an element in a node. */
  findByElement(ref: ElementRef): Record<string, Flow> {
    const filtered: Record<string, Flow> = {};
    for (const [id, flow] of Object.entries(this.list()))
      if (Object.values(flow.nodes).some((node) => node.ref.type === ref.type && node.ref.id === ref.id)) filtered[id] = flow;
    return filtered;
  }

  /**
   * Draws an existing connection on a flow: each end merges into the node of its element when the flow has exactly one,
   * else it gets a new node, placed below what is drawn (the command line never sends coordinates). Returns the edge's key;
   * drawing it twice is one edge.
   */
  draw(flowId: string, connectionId: string): string {
    const flow = this.get(flowId);
    const connection = this.connectionProvider.get(connectionId);
    const nodeOf = (ref: ElementRef): string => {
      const matching = Object.keys(flow.nodes).filter((key) => sameRef(flow.nodes[key]!.ref, ref));
      if (matching.length === 1) return matching[0]!;
      const key = freeKey(flow.nodes, refKey(ref).replace(/[^A-Za-z0-9_-]/g, "-"));
      flow.nodes[key] = { ref } as Flow["nodes"][string];
      return key;
    };
    const fromNode = nodeOf(connection.from);
    const toNode = nodeOf(connection.to);
    for (const [key, edge] of Object.entries(flow.edges))
      if (edge.connectionId === connectionId && edge.fromNode === fromNode && edge.toNode === toNode) return key;
    const key = freeKey(flow.edges, connectionId);
    flow.edges[key] = { connectionId, fromNode, toNode };
    flow.nodes = placeMissingPositions(flow).nodes;
    return key;
  }

  /** Removes a connection's edges from one flow only; the connection and its access stay. */
  erase(flowId: string, connectionId: string): void {
    const flow = this.get(flowId);
    for (const [key, edge] of Object.entries(flow.edges)) if (edge.connectionId === connectionId) delete flow.edges[key];
  }

  count(): number {
    return Object.keys(this.list()).length;
  }
}

/** A key not yet in the record: the base, else the base with "-<n>". */
function freeKey(record: Record<string, unknown>, base: string): string {
  const stem = base.slice(0, 90);
  if (!(stem in record)) return stem;
  for (let n = 2; ; n++) if (!(`${stem}-${n}` in record)) return `${stem}-${n}`;
}
