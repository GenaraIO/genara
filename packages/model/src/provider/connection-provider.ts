import type {
  AccessLevel,
  Connection,
  ElementRef,
  Flow,
  ProjectSpecification,
} from "@/types/index.js";
import { connectionIdOf, pairAllowed, sameRef } from "@/types/index.js";

const stronger = (a: AccessLevel | undefined, b: AccessLevel | undefined): AccessLevel | undefined =>
  a === undefined || b === undefined ? undefined : a === "readwrite" || b === "readwrite" ? "readwrite" : "read";

/** The connections of a project: the one graph that holds all access, and the flows that draw them. */
export class ConnectionProvider {
  project: ProjectSpecification;
  constructor(project: ProjectSpecification) {
    this.project = project;
  }

  list(): Record<string, Connection> {
    return this.project.connections ?? {};
  }

  get(connectionId: string): Connection {
    const connection = this.list()[connectionId];
    if (!connection)
      throw new Error(`Connection with ID ${connectionId} not found in project`);
    return connection;
  }

  /** The connection between two ends, if there is one. */
  find(from: ElementRef, to: ElementRef): Connection | undefined {
    return this.list()[connectionIdOf(from, to)];
  }

  /**
   * Connects two ends and returns the connection's id. The same pair again finds the same connection and only raises its
   * access: the higher level wins, absent being readwrite.
   */
  connect(from: ElementRef, to: ElementRef, access?: AccessLevel): string {
    if (!pairAllowed(from.type, to.type))
      throw new Error(`A ${from.type} cannot be connected to a ${to.type}`);
    if (access !== undefined && to.type !== "database")
      throw new Error("Only a connection into a database carries an access level");
    const id = connectionIdOf(from, to);
    const known = this.project.connections[id];
    if (known) {
      if (to.type === "database") {
        const level = stronger(known.access, access);
        if (level === undefined) delete known.access;
        else known.access = level;
      }
      return id;
    }
    this.project.connections[id] = { id, from, to, ...(access ? { access } : {}) };
    return id;
  }

  /** Every connection with the element at either end; a tool ref without endpoint key matches all of its endpoints. */
  findByElement(ref: ElementRef): Record<string, Connection> {
    const touches = (end: ElementRef) =>
      ref.endpointKey === undefined ? end.type === ref.type && end.id === ref.id : sameRef(end, ref);
    const filtered: Record<string, Connection> = {};
    for (const [id, connection] of Object.entries(this.list()))
      if (touches(connection.from) || touches(connection.to)) filtered[id] = connection;
    return filtered;
  }

  /** The flows that draw a connection. */
  flowsOf(connectionId: string): Record<string, Flow> {
    const filtered: Record<string, Flow> = {};
    for (const [id, flow] of Object.entries(this.project.flows ?? {}))
      if (Object.values(flow.edges).some((edge) => edge.connectionId === connectionId)) filtered[id] = flow;
    return filtered;
  }

  /** A connection that flows still draw is deleted only on confirmation: the answer names those flows. */
  canDelete(connectionId: string): {
    canDelete: boolean;
    flowRefs: Record<string, Flow>;
    message?: string;
  } {
    const flows = this.flowsOf(connectionId);
    const count = Object.keys(flows).length;
    return count > 0
      ? { canDelete: false, flowRefs: flows, message: `Connection is drawn by ${count} flow(s): ${Object.values(flows).map((flow) => flow.name).join(", ")}` }
      : { canDelete: true, flowRefs: {} };
  }

  /** Deletes a connection and, when `confirmed`, its edges in every flow; without confirmation a drawn one is refused. */
  delete(connectionId: string, confirmed = false): void {
    const check = this.canDelete(connectionId);
    if (!check.canDelete && !confirmed) throw new Error(check.message);
    for (const flow of Object.values(this.project.flows ?? {}))
      for (const [key, edge] of Object.entries(flow.edges))
        if (edge.connectionId === connectionId) delete flow.edges[key];
    delete this.project.connections[connectionId];
  }

  /** The cascade of deleting an element: its connections, and its nodes and edges in every flow. */
  deleteByElement(ref: ElementRef): void {
    for (const id of Object.keys(this.findByElement(ref))) this.delete(id, true);
    const matches = (node: ElementRef) =>
      node.type === ref.type && node.id === ref.id && (ref.endpointKey === undefined || node.endpointKey === ref.endpointKey);
    for (const flow of Object.values(this.project.flows ?? {})) {
      const gone = Object.keys(flow.nodes).filter((key) => matches(flow.nodes[key]!.ref));
      for (const key of gone) delete flow.nodes[key];
      for (const [key, edge] of Object.entries(flow.edges))
        if (gone.includes(edge.fromNode) || gone.includes(edge.toNode)) delete flow.edges[key];
    }
  }

  count(): number {
    return Object.keys(this.list()).length;
  }
}
