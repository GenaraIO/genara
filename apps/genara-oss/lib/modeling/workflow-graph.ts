import * as Y from 'yjs';
import type { AccessLevel } from '@genara-io/sdk-spec';

export type Fields = Record<string, unknown>;
// The canvas as it is stored and saved: elements and connectors by id, each a plain object.
export type WorkflowGraph = { elements: Record<string, Fields>; connectors: Record<string, Fields> };

export const ELEMENT_TYPES = ['endpoint', 'event', 'process', 'actor', 'database', 'cronJob', 'service', 'externalTool'] as const;
export type ElementType = (typeof ELEMENT_TYPES)[number];
type RefElementType = Exclude<ElementType, 'actor'>;

// The field each element type points with; an actor points nowhere, the tool element says toolId.
export const REF_FIELD: Record<RefElementType, string> = {
  endpoint: 'endpointId',
  event: 'eventId',
  process: 'processId',
  database: 'databaseId',
  service: 'serviceId',
  externalTool: 'toolId',
  cronJob: 'cronJobId',
};

export type Labelled = { label: string; detail?: string; serviceId?: string };
export type WorkflowLabels = {
  endpoints: Map<string, Labelled>;
  events: Map<string, Labelled>;
  processes: Map<string, Labelled>;
  databases: Map<string, Labelled>;
  services: Map<string, Labelled>;
  tools: Map<string, Labelled>;
  cronJobs: Map<string, Labelled>;
};
export type PaletteEntry = { id: string } & Labelled;
export type WorkflowPalette = Record<'endpoints' | 'events' | 'processes' | 'databases' | 'services' | 'tools' | 'cronJobs', PaletteEntry[]>;

export type ElementView = {
  id: string;
  type: ElementType;
  position: { x: number; y: number };
  label: string;
  detail?: string;
  refId?: string;
  eventType?: string;
  missing?: boolean;
};
export type ConnectorView = { id: string; originId: string; destinationId: string; access?: AccessLevel };
export type ServiceDependency = { fromServiceId: string; toServiceId: string; workflows: { id: string; name: string }[] };

const readRecords = (value: unknown): Record<string, Fields> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Fields>) : {};

export const readText = (value: unknown): string | undefined => (typeof value === 'string' && value.length > 0 ? value : undefined);

const readPosition = (value: unknown): { x: number; y: number } => {
  const raw = value as { x?: unknown; y?: unknown } | null | undefined;
  return { x: typeof raw?.x === 'number' ? raw.x : 0, y: typeof raw?.y === 'number' ? raw.y : 0 };
};

/** The canvas as plain JSON; a column that holds no object reads as empty. */
export const readGraph = (row: { elements: unknown; connectors: unknown }): WorkflowGraph => ({ elements: readRecords(row.elements), connectors: readRecords(row.connectors) });

/** The canvas of a history state, or null when it carries none (a state from before the canvas was recorded). */
export function parseCanvas(value: unknown): WorkflowGraph | null {
  const canvas = value as { elements?: unknown; connectors?: unknown } | null | undefined;
  const isMap = (entry: unknown) => !!entry && typeof entry === 'object' && !Array.isArray(entry);
  return isMap(canvas?.elements) && isMap(canvas?.connectors) ? { elements: canvas!.elements as Record<string, Fields>, connectors: canvas!.connectors as Record<string, Fields> } : null;
}

const isElementType = (type: unknown): type is ElementType => typeof type === 'string' && (ELEMENT_TYPES as readonly string[]).includes(type);

/** The id an element points at; undefined for an actor or an element of an unknown type. */
export function readRefId(fields: Fields): string | undefined {
  const type = fields.type;
  return isElementType(type) && type !== 'actor' ? readText(fields[REF_FIELD[type]]) : undefined;
}

/** Whether the element points at one of the ids, by its own reference field and not by text. */
export const isPointingAt = (fields: Fields, ids: ReadonlySet<string>): boolean => {
  const ref = readRefId(fields);
  return ref !== undefined && ids.has(ref);
};

/** The element ids that draw one of the entity ids. */
export const findDrawingElements = (graph: WorkflowGraph, ids: ReadonlySet<string>): string[] =>
  Object.entries(graph.elements).filter(([, fields]) => isPointingAt(fields, ids)).map(([id]) => id);

/** A copy without the matching elements and without every arrow on them; count is the elements cut. */
export function cutElements(graph: WorkflowGraph, matches: (fields: Fields) => boolean): { graph: WorkflowGraph; count: number } {
  const doomed = new Set(Object.keys(graph.elements).filter((id) => matches(graph.elements[id]!)));
  if (doomed.size === 0) return { graph, count: 0 };
  const elements = Object.fromEntries(Object.entries(graph.elements).filter(([id]) => !doomed.has(id)));
  const connectors = Object.fromEntries(
    Object.entries(graph.connectors).filter(([, fields]) => !doomed.has(fields.originId as string) && !doomed.has(fields.destinationId as string)),
  );
  return { graph: { elements, connectors }, count: doomed.size };
}

// Events, actors and resources belong to no service; a service element is the service itself.
function findServiceOfElement(graph: WorkflowGraph, labels: WorkflowLabels, elementId: unknown): string | undefined {
  const fields = typeof elementId === 'string' ? graph.elements[elementId] : undefined;
  if (fields?.type === 'endpoint') return labels.endpoints.get(readText(fields.endpointId) ?? '')?.serviceId;
  if (fields?.type === 'process') return labels.processes.get(readText(fields.processId) ?? '')?.serviceId;
  if (fields?.type === 'service') return labels.services.has(readText(fields.serviceId) ?? '') ? readText(fields.serviceId) : undefined;
  return undefined;
}

/** A process has no route: an arrow from another service has to point at an endpoint. */
export function hasForeignProcessArrow(graph: WorkflowGraph, labels: WorkflowLabels): boolean {
  return Object.values(graph.connectors).some((connector) => {
    const destination = typeof connector.destinationId === 'string' ? graph.elements[connector.destinationId] : undefined;
    if (destination?.type !== 'process') return false;
    const from = findServiceOfElement(graph, labels, connector.originId);
    const to = findServiceOfElement(graph, labels, connector.destinationId);
    return Boolean(from && to && from !== to);
  });
}

function buildElementView(id: string, fields: Fields, labels: WorkflowLabels): ElementView | null {
  const position = readPosition(fields.position);
  const type = fields.type;
  if (type === 'actor') return { id, type, position, label: readText(fields.name) ?? '', detail: readText(fields.description) };
  // An element type this version does not know is skipped: a newer client may have written it.
  if (!isElementType(type)) return null;
  const refId = readRefId(fields);
  const sources: Record<RefElementType, Map<string, Labelled>> = {
    endpoint: labels.endpoints, event: labels.events, process: labels.processes, database: labels.databases,
    service: labels.services, externalTool: labels.tools, cronJob: labels.cronJobs,
  };
  const resolved = refId ? sources[type as RefElementType].get(refId) : undefined;
  return {
    id, type, position, label: resolved?.label ?? '', detail: resolved?.detail, refId,
    eventType: type === 'event' ? readText(fields.eventType) : undefined,
    missing: resolved ? undefined : true,
  };
}

/** The elements as the canvas reads them, labels resolved; a deleted target shows as missing. */
export const buildElementViews = (graph: WorkflowGraph, labels: WorkflowLabels): ElementView[] =>
  Object.entries(graph.elements).map(([id, fields]) => buildElementView(id, fields, labels)).filter((view): view is ElementView => view !== null);

/** The arrows between rendered elements only; one into nowhere is dropped. */
export function buildConnectorViews(graph: WorkflowGraph, known: ReadonlySet<string>): ConnectorView[] {
  return Object.entries(graph.connectors)
    .map(([id, fields]) => ({
      id,
      originId: readText(fields.originId) ?? '',
      destinationId: readText(fields.destinationId) ?? '',
      ...(fields.access === 'read' || fields.access === 'readwrite' ? { access: fields.access as AccessLevel } : {}),
    }))
    .filter((connector) => known.has(connector.originId) && known.has(connector.destinationId));
}

export function buildPalette(labels: WorkflowLabels): WorkflowPalette {
  const list = (from: Map<string, Labelled>): PaletteEntry[] => [...from.entries()].map(([id, labelled]) => ({ id, ...labelled }));
  return {
    endpoints: list(labels.endpoints), events: list(labels.events), processes: list(labels.processes), databases: list(labels.databases),
    services: list(labels.services), tools: list(labels.tools), cronJobs: list(labels.cronJobs),
  };
}

/** Derived, not stored: an arrow between elements of two services means the origin calls the destination. */
export function buildServiceDependencies(workflows: { id: string; name: string; graph: WorkflowGraph }[], labels: WorkflowLabels): ServiceDependency[] {
  const byPair = new Map<string, ServiceDependency>();
  for (const workflow of workflows) {
    for (const connector of Object.values(workflow.graph.connectors)) {
      const from = findServiceOfElement(workflow.graph, labels, connector.originId);
      const to = findServiceOfElement(workflow.graph, labels, connector.destinationId);
      if (!from || !to || from === to) continue;
      const key = `${from}->${to}`;
      const entry = byPair.get(key) ?? { fromServiceId: from, toServiceId: to, workflows: [] };
      if (!entry.workflows.some((known) => known.id === workflow.id)) entry.workflows.push({ id: workflow.id, name: workflow.name });
      byPair.set(key, entry);
    }
  }
  return [...byPair.values()];
}

/** The names of the actor elements over all canvases, each once. */
export const collectActorNames = (graphs: WorkflowGraph[]): string[] => [
  ...new Set(graphs.flatMap((graph) => Object.values(graph.elements).flatMap((fields) => (fields.type === 'actor' ? [readText(fields.name)] : [])).filter((name): name is string => !!name))),
];

// A fixed client id, so two encodings of one canvas agree.
const STATE_CLIENT_ID = 1;

/** The canvas as the editor's shared document, base64: one map per element and arrow, field by field. */
export function buildCanvasState(graph: WorkflowGraph): string {
  const doc = new Y.Doc();
  doc.clientID = STATE_CLIENT_ID;
  for (const [key, entries] of [['elements', graph.elements], ['connectors', graph.connectors]] as const) {
    const target = doc.getMap<Y.Map<unknown>>(key);
    for (const [id, fields] of Object.entries(entries)) {
      const map = new Y.Map<unknown>();
      target.set(id, map);
      for (const [field, value] of Object.entries(fields)) map.set(field, value);
    }
  }
  const state = Buffer.from(Y.encodeStateAsUpdate(doc)).toString('base64');
  doc.destroy();
  return state;
}
