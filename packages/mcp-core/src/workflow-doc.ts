import { GenaraApiError } from './errors';
import { layeredLayout, ROW_HEIGHT } from './workflow-layout';

// The canvas as project-service stores it: elements and connectors by id, each a plain object.
type Fields = Record<string, unknown>;
export type WorkflowGraph = { elements: Record<string, Fields>; connectors: Record<string, Fields> };

const REF_FIELD = { endpoint: 'endpointId', event: 'eventId', process: 'processId', database: 'databaseId', service: 'serviceId', externalTool: 'toolId', cronJob: 'cronJobId' } as const;

export const EVENT_TYPES = ['start', 'intermediate', 'end'] as const;

export type NewStep =
  | { kind: 'endpoint' | 'process' | 'database' | 'service' | 'cronJob'; refId: string }
  | { kind: 'externalTool'; refId: string; endpointKey?: string }
  | { kind: 'event'; refId: string; eventType: (typeof EVENT_TYPES)[number] }
  | { kind: 'actor'; name: string };

/** A number is an index into this call's `steps`; a string is the id of an element already there. */
export type Link = { from: number | string; to: number | string; access?: 'read' | 'readwrite' };

export type WorkflowChange = {
  steps?: NewStep[];
  links?: Link[];
  removeElementIds?: string[];
  removeConnectorIds?: string[];
  /** Re-lays every element, not only the new ones — what layout_workflow asks for. */
  relayout?: boolean;
};

export type WorkflowEdit = {
  /** The canvas after the change, whole: project-service replaces it at the version it was read at. */
  graph: WorkflowGraph;
  elementIds: string[];
  connectorIds: string[];
  removedElementIds: string[];
  removedConnectorIds: string[];
  skippedLinks: number;
};

/** Which service owns an endpoint or process id; absent where the caller does not know (nothing is refused then). */
export type ServiceOwners = { endpoint: ReadonlyMap<string, string>; process: ReadonlyMap<string, string> };

// New steps go in a row under everything already drawn, so a later call never stacks on top
// of an earlier one.
function nextRow(graph: WorkflowGraph): number {
  let lowest: number | undefined;
  for (const element of Object.values(graph.elements)) {
    const y = (element.position as { y?: unknown } | undefined)?.y;
    if (typeof y === 'number') lowest = lowest === undefined ? y : Math.max(lowest, y);
  }
  return lowest === undefined ? 0 : lowest + ROW_HEIGHT;
}

// Columns come from the whole graph, so a new step sits right of its caller even when that one was
// drawn earlier; only the listed ids move, below `row`, so nobody's hand-placed nodes jump.
function place(graph: WorkflowGraph, only: string[] | undefined, row: number): void {
  const ids = Object.keys(graph.elements);
  const edges = Object.values(graph.connectors).map((connector) => [String(connector.originId), String(connector.destinationId)] as const);
  const layout = layeredLayout(ids, edges);
  if (!only) {
    for (const id of ids) graph.elements[id]!.position = layout.get(id)!;
    return;
  }
  // Rows from the new steps alone: drawn nodes in the same column must not push them further down.
  const fresh = new Set(only);
  const rows = layeredLayout(only, edges.filter(([from, to]) => fresh.has(from) && fresh.has(to)));
  for (const id of only) {
    graph.elements[id]!.position = { x: layout.get(id)!.x, y: row + rows.get(id)!.y };
  }
}

/** A link end that repeats a step's reference as given (a name like "GET /books" or "World") points at that step's index, when only one step has it. */
export function mapLinkNames<L extends { from: number | string; to: number | string }>(links: L[] | undefined, given: ({ name: string } | { refId: string })[]): L[] | undefined {
  if (!links) return links;
  const labels = given.map((step) => ('name' in step ? step.name : step.refId));
  const map = (end: number | string) => {
    if (typeof end === 'number') return end;
    const at = labels.flatMap((label, index) => (label === end ? [index] : []));
    return at.length === 1 ? at[0]! : end;
  };
  return links.map((link) => ({ ...link, from: map(link.from), to: map(link.to) }));
}

/** The canvas of a workflow nothing was drawn in, for checking a change before the workflow exists. */
export const emptyWorkflowGraph = (): WorkflowGraph => ({ elements: {}, connectors: {} });

// Applies one change to a copy of the stored canvas and returns the whole result; the route refuses with 409 on a stale read.
export function editWorkflow(stored: WorkflowGraph, change: WorkflowChange, owners?: ServiceOwners): WorkflowEdit {
  const graph: WorkflowGraph = structuredClone({ elements: stored.elements, connectors: stored.connectors });

  const steps = change.steps ?? [];
  const elementIds = steps.map(() => crypto.randomUUID());
  const removed = new Set(change.removeElementIds ?? []);
  // What a link end may name besides an index or element id: an actor's name or the endpoint, process, database ... it references.
  const labelOf = (element: Fields): string => (element.type === 'actor' ? String(element.name) : String(element[REF_FIELD[element.type as keyof typeof REF_FIELD]] ?? ''));
  const stepLabel = (index: number): string => {
    const step = steps[index]!;
    return step.kind === 'actor' ? step.name : step.refId;
  };
  const listEnds = (): string => {
    const indexes = steps.map((step, index) => `${index} (${step.kind} ${stepLabel(index)})`);
    const drawn = Object.entries(graph.elements).filter(([id]) => !removed.has(id)).slice(0, 20).map(([id, element]) => `${id} (${String(element.type)} ${labelOf(element)})`);
    return [indexes.length ? `indexes of this call's steps: ${indexes.join(', ')}` : '', drawn.length ? `drawn elements: ${drawn.join(', ')}` : ''].filter(Boolean).join('; ') || 'nothing yet';
  };
  const resolve = (end: number | string): string => {
    // A whole number sent as text ("0") is an index too.
    const index = typeof end === 'number' ? end : /^\d+$/.test(end) ? Number(end) : undefined;
    if (index !== undefined) {
      const id = elementIds[index];
      if (id === undefined) throw new GenaraApiError(400, `link end ${end} is not an index of steps — valid ends: ${listEnds()}`);
      return id;
    }
    const name = String(end);
    if (name in graph.elements && !removed.has(name)) return name;
    const matches = [
      ...steps.flatMap((_, at) => (stepLabel(at) === name ? [elementIds[at]!] : [])),
      ...Object.entries(graph.elements).flatMap(([id, element]) => (!removed.has(id) && labelOf(element) === name ? [id] : [])),
    ];
    if (matches.length === 1) return matches[0]!;
    const why = matches.length > 1 ? `names ${matches.length} elements` : 'is no element of this workflow';
    throw new GenaraApiError(400, `link end "${end}" ${why} — use a step index or element id; valid ends: ${listEnds()}`);
  };
  // Resolved before anything changes: a bad link must leave the workflow untouched, not half-drawn.
  const links = (change.links ?? []).map((link) => [resolve(link.from), resolve(link.to), link.access] as const);

  // An element's kind and referenced id, from this call's steps or the stored canvas.
  const refOf = (id: string): { kind?: unknown; refId?: unknown } => {
    const step = steps[elementIds.findIndex((candidate) => candidate === id)];
    if (step) return { kind: step.kind, refId: 'refId' in step ? step.refId : undefined };
    const element = graph.elements[id];
    const kind = element?.type;
    return { kind, refId: kind === 'endpoint' || kind === 'process' ? element?.[REF_FIELD[kind]] : undefined };
  };
  const serviceOf = (id: string): string | undefined => {
    const { kind, refId } = refOf(id);
    if ((kind !== 'endpoint' && kind !== 'process') || typeof refId !== 'string') return undefined;
    return owners?.[kind].get(refId);
  };
  // A process has no route: a call from another service has to target an endpoint.
  for (const [originId, destinationId] of links) {
    const from = serviceOf(originId);
    const to = serviceOf(destinationId);
    if (refOf(destinationId).kind === 'process' && from && to && from !== to) {
      throw new GenaraApiError(
        400,
        'an arrow from one service cannot point at a process of another service — point it at that service\'s endpoint; nothing was written',
      );
    }
  }

  const connectorIds: string[] = [];
  const removedElementIds: string[] = [];
  const removedConnectorIds: string[] = [];
  let skippedLinks = 0;

  const row = nextRow(graph);
  steps.forEach((step, index) => {
    const element: Fields = { type: step.kind, position: { x: 0, y: row } };
    if (step.kind === 'actor') {
      element.name = step.name;
    } else {
      element[REF_FIELD[step.kind]] = step.refId;
      if (step.kind === 'event') element.eventType = step.eventType;
      if (step.kind === 'externalTool' && step.endpointKey) element.endpointKey = step.endpointKey;
    }
    graph.elements[elementIds[index]!] = element;
  });

  // Only what was actually there is reported.
  for (const id of change.removeConnectorIds ?? []) {
    if (!(id in graph.connectors)) continue;
    delete graph.connectors[id];
    removedConnectorIds.push(id);
  }
  for (const id of removed) {
    if (!(id in graph.elements)) continue;
    delete graph.elements[id];
    removedElementIds.push(id);
  }
  // No edge into nowhere: a connector touching a removed element goes with it, as in the canvas.
  for (const [id, connector] of Object.entries(graph.connectors)) {
    if (removed.has(connector.originId as string) || removed.has(connector.destinationId as string)) {
      delete graph.connectors[id];
      removedConnectorIds.push(id);
    }
  }

  const existing = new Set(Object.values(graph.connectors).map((c) => `${String(c.originId)}>${String(c.destinationId)}`));
  for (const [originId, destinationId, access] of links) {
    const key = `${originId}>${destinationId}`;
    if (originId === destinationId || existing.has(key)) {
      skippedLinks += 1;
      continue;
    }
    const targetType = graph.elements[destinationId]!.type;
    const intoResource = targetType === 'database';
    if (access && !intoResource) throw new GenaraApiError(400, 'only an arrow into a database carries an access level');
    existing.add(key);
    const id = crypto.randomUUID();
    graph.connectors[id] = { originId, destinationId, ...(intoResource ? { access: access ?? 'readwrite' } : {}) };
    connectorIds.push(id);
  }

  if (change.relayout || steps.length > 0) place(graph, change.relayout ? undefined : elementIds, row);
  return { graph, elementIds, connectorIds, removedElementIds, removedConnectorIds, skippedLinks };
}

/** The arrows create_workflow draws when the caller gives none: every actor to every endpoint, or else the steps in order. */
export function buildDefaultLinks(steps: NewStep[]): Link[] {
  const actors = steps.flatMap((step, index) => (step.kind === 'actor' ? [index] : []));
  const endpoints = steps.flatMap((step, index) => (step.kind === 'endpoint' ? [index] : []));
  if (actors.length > 0 && endpoints.length > 0) return actors.flatMap((from) => endpoints.map((to) => ({ from, to })));
  return steps.slice(1).map((_, index) => ({ from: index, to: index + 1 }));
}
