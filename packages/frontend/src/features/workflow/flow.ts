import type { Edge, Node } from "@xyflow/react";
import type {
  WorkflowElementType,
  WorkflowPalette,
  WorkflowPaletteEntry,
  WorkflowResponse,
} from "@core/schemas/workflow";
import { translate } from "@/i18n";
import type { AccessLevel, WorkflowGraph } from "./doc";

export type WorkflowNodeData = {
  label: string;
  detail?: string;
  kind: WorkflowElementType;
  refId?: string;
  eventType?: string;
  missing: boolean;
};

export type WorkflowNode = Node<WorkflowNodeData, "workflowElement">;

/** A call is drawn solid; an edge leaving an event or a cron job is a trigger and drawn dashed; access goes into a database. */
export type WorkflowEdgeKind = "call" | "event" | "access";

export type WorkflowEdge = Edge<{ kind: WorkflowEdgeKind; access?: AccessLevel }>;

export const WORKFLOW_NODE_TYPE = "workflowElement";

const PALETTE_KEY = {
  endpoint: "endpoints",
  event: "events",
  process: "processes",
  database: "databases",
  service: "services",
  externalTool: "tools",
  cronJob: "cronJobs",
} as const;

const accessLabel = (access: AccessLevel): string => translate("workflow", `edge.${access}`);

const TRIGGERS = new Set<WorkflowElementType | undefined>(["event", "cronJob"]);

export function toFlow(
  graph: WorkflowGraph,
  palette: WorkflowPalette,
): { nodes: WorkflowNode[]; edges: WorkflowEdge[] } {
  const lookup = {
    endpoints: new Map(palette.endpoints.map((entry) => [entry.id, entry])),
    events: new Map(palette.events.map((entry) => [entry.id, entry])),
    processes: new Map(palette.processes.map((entry) => [entry.id, entry])),
    databases: new Map(palette.databases.map((entry) => [entry.id, entry])),
    services: new Map(palette.services.map((entry) => [entry.id, entry])),
    tools: new Map(palette.tools.map((entry) => [entry.id, entry])),
    cronJobs: new Map(palette.cronJobs.map((entry) => [entry.id, entry])),
  };

  const nodes: WorkflowNode[] = graph.elements.map((element) => {
    let resolved: Pick<WorkflowPaletteEntry, "label" | "detail"> | undefined;
    if (element.type === "actor") {
      resolved = element.name ? { label: element.name, detail: element.description } : undefined;
    } else if (element.refId) {
      resolved = lookup[PALETTE_KEY[element.type]].get(element.refId);
    }

    return {
      id: element.id,
      type: WORKFLOW_NODE_TYPE,
      position: element.position,
      data: {
        label: resolved?.label ?? "",
        detail: element.endpointKey ?? resolved?.detail,
        kind: element.type,
        refId: element.refId,
        eventType: element.eventType,
        missing: resolved === undefined,
      },
    };
  });

  const typeOf = new Map(graph.elements.map((element) => [element.id, element.type]));
  const edges: WorkflowEdge[] = graph.connectors.map((connector) => ({
    id: connector.id,
    source: connector.originId,
    target: connector.destinationId,
    ...(connector.access
      ? { label: accessLabel(connector.access), data: { kind: "access" as const, access: connector.access } }
      : { data: { kind: TRIGGERS.has(typeOf.get(connector.originId)) ? ("event" as const) : ("call" as const) } }),
  }));

  return { nodes, edges };
}

/** A process has no route: an arrow from another service has to point at an endpoint. */
export function pointsIntoForeignProcess(
  graph: WorkflowGraph,
  palette: WorkflowPalette,
  originId: string,
  destinationId: string,
): boolean {
  const serviceOf = (id: string): string | undefined => {
    const element = graph.elements.find((candidate) => candidate.id === id);
    if (!element?.refId) return undefined;
    if (element.type === "endpoint") return palette.endpoints.find((entry) => entry.id === element.refId)?.serviceId;
    if (element.type === "process") return palette.processes.find((entry) => entry.id === element.refId)?.serviceId;
    return undefined;
  };
  const destination = graph.elements.find((candidate) => candidate.id === destinationId);
  if (destination?.type !== "process") return false;
  const from = serviceOf(originId);
  const to = serviceOf(destinationId);
  return Boolean(from && to && from !== to);
}

const sameData = (a: WorkflowNode["data"], b: WorkflowNode["data"]) =>
  a.label === b.label &&
  a.detail === b.detail &&
  a.kind === b.kind &&
  a.eventType === b.eventType &&
  a.missing === b.missing;

/** Takes the document's nodes but keeps what React Flow owns: measured size, selection, a drag in progress. */
export function mergeNodes(
  current: WorkflowNode[],
  next: WorkflowNode[],
  dragging: ReadonlySet<string>,
): WorkflowNode[] {
  const byId = new Map(current.map((node) => [node.id, node]));
  return next.map((node) => {
    const previous = byId.get(node.id);
    if (!previous) return node;
    const position = dragging.has(node.id) ? previous.position : node.position;
    const data = sameData(previous.data, node.data) ? previous.data : node.data;
    const moved = position.x !== previous.position.x || position.y !== previous.position.y;
    return moved || data !== previous.data ? { ...previous, position, data } : previous;
  });
}

export function mergeEdges(current: WorkflowEdge[], next: WorkflowEdge[]): WorkflowEdge[] {
  const byId = new Map(current.map((edge) => [edge.id, edge]));
  return next.map((edge) => {
    const previous = byId.get(edge.id);
    if (!previous) return edge;
    const same =
      previous.source === edge.source &&
      previous.target === edge.target &&
      previous.data?.kind === edge.data?.kind &&
      previous.data?.access === edge.data?.access;
    return same ? previous : { ...edge, selected: previous.selected };
  });
}

export function nextPosition(graph: WorkflowGraph): { x: number; y: number } {
  if (graph.elements.length === 0) return { x: 80, y: 120 };
  const rightmost = graph.elements.reduce((max, element) =>
    element.position.x > max.position.x ? element : max,
  );
  return { x: rightmost.position.x + 260, y: rightmost.position.y };
}

/** The REST view as a canvas: labels are already resolved, nothing here is editable. */
export function fromView(workflow: WorkflowResponse): { nodes: WorkflowNode[]; edges: Edge[] } {
  const nodes: WorkflowNode[] = workflow.elements.map((element) => ({
    id: element.id,
    type: WORKFLOW_NODE_TYPE,
    position: element.position,
    data: {
      label: element.label,
      detail: element.detail,
      kind: element.type,
      eventType: element.eventType,
      missing: element.missing === true,
    },
  }));

  const edges: Edge[] = workflow.connectors.map((connector) => ({
    id: connector.id,
    source: connector.originId,
    target: connector.destinationId,
    ...(connector.access ? { label: accessLabel(connector.access) } : {}),
  }));

  return { nodes, edges };
}
