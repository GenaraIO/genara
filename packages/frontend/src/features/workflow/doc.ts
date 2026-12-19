import * as Y from "yjs";
import type { WorkflowElementType, WorkflowPosition } from "@core/schemas/workflow";

// Must mirror project-service's workflow-crdt.ts, or a merge yields a document neither side can read.
export const ELEMENTS_KEY = "elements";
export const CONNECTORS_KEY = "connectors";

export const elementsMap = (doc: Y.Doc): Y.Map<Y.Map<unknown>> =>
  doc.getMap<Y.Map<unknown>>(ELEMENTS_KEY);

export const connectorsMap = (doc: Y.Doc): Y.Map<Y.Map<unknown>> =>
  doc.getMap<Y.Map<unknown>>(CONNECTORS_KEY);

export type WorkflowDocElement = {
  id: string;
  type: WorkflowElementType;
  position: WorkflowPosition;
  refId?: string;
  endpointKey?: string;
  eventType?: string;
  name?: string;
  description?: string;
};

export type AccessLevel = "read" | "readwrite";

export type WorkflowDocConnector = { id: string; originId: string; destinationId: string; access?: AccessLevel };

export type WorkflowGraph = {
  elements: WorkflowDocElement[];
  connectors: WorkflowDocConnector[];
};

export type WorkflowCanvas = {
  elements: Record<string, Record<string, unknown>>;
  connectors: Record<string, Record<string, unknown>>;
};

export type NewWorkflowElement =
  | { type: "endpoint" | "process" | "database" | "service" | "cronJob"; refId: string; position: WorkflowPosition }
  | { type: "externalTool"; refId: string; endpointKey?: string; position: WorkflowPosition }
  | { type: "event"; refId: string; eventType: string; position: WorkflowPosition }
  | { type: "actor"; name: string; position: WorkflowPosition };

// The reference field per type, as project-service stores it.
const REF_FIELD = {
  endpoint: "endpointId",
  event: "eventId",
  process: "processId",
  database: "databaseId",
  service: "serviceId",
  externalTool: "toolId",
  cronJob: "cronJobId",
} as const;

const ELEMENT_TYPES = new Set<string>(["endpoint", "event", "process", "actor", "database", "cronJob", "service", "externalTool"]);

// Only an arrow into a database carries an access level; it starts as read and write.
const isResource = (type: unknown): boolean => type === "database";

const asString = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

const round = (position: WorkflowPosition): WorkflowPosition => ({
  x: Math.round(position.x),
  y: Math.round(position.y),
});

/** Undo for this tab's own canvas steps: whatever the provider applies carries its origin and is never tracked. */
export function createOwnUndo(doc: Y.Doc): Y.UndoManager {
  return new Y.UndoManager([elementsMap(doc), connectorsMap(doc)]);
}

export function docFromState(state: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, state);
  return doc;
}

// Touches only `position`, so a concurrent rename survives; that is why each element is its own Y.Map.
export function moveElement(doc: Y.Doc, id: string, position: WorkflowPosition): boolean {
  const element = elementsMap(doc).get(id);
  if (!element) return false;
  element.set("position", round(position));
  return true;
}

export function addElement(doc: Y.Doc, element: NewWorkflowElement): string {
  const id = crypto.randomUUID();
  const map = new Y.Map<unknown>();
  doc.transact(() => {
    elementsMap(doc).set(id, map);
    map.set("type", element.type);
    map.set("position", round(element.position));
    if (element.type === "actor") {
      map.set("name", element.name);
    } else {
      map.set(REF_FIELD[element.type], element.refId);
      if (element.type === "event") map.set("eventType", element.eventType);
      if (element.type === "externalTool" && element.endpointKey) map.set("endpointKey", element.endpointKey);
    }
  });
  return id;
}

/** Also removes every connector touching the elements. */
export function removeElements(doc: Y.Doc, ids: string[]): void {
  const gone = new Set(ids);
  doc.transact(() => {
    for (const id of gone) elementsMap(doc).delete(id);
    for (const [id, connector] of connectorsMap(doc).entries()) {
      if (gone.has(connector.get("originId") as string) ||
        gone.has(connector.get("destinationId") as string)) {
        connectorsMap(doc).delete(id);
      }
    }
  });
}

/** Returns the new connector's id, or null for a self-loop, a duplicate or an unknown end. */
export function addConnector(doc: Y.Doc, originId: string, destinationId: string): string | null {
  if (originId === destinationId) return null;
  const elements = elementsMap(doc);
  if (!elements.has(originId) || !elements.has(destinationId)) return null;
  for (const connector of connectorsMap(doc).values()) {
    if (connector.get("originId") === originId &&
      connector.get("destinationId") === destinationId) {
      return null;
    }
  }

  const id = crypto.randomUUID();
  const map = new Y.Map<unknown>();
  doc.transact(() => {
    connectorsMap(doc).set(id, map);
    map.set("originId", originId);
    map.set("destinationId", destinationId);
    if (isResource(elements.get(destinationId)!.get("type"))) map.set("access", "readwrite");
  });
  return id;
}

/** Sets the level of an arrow into a database; false for any other arrow. */
export function setConnectorAccess(doc: Y.Doc, id: string, access: AccessLevel): boolean {
  const connector = connectorsMap(doc).get(id);
  const target = connector ? elementsMap(doc).get(connector.get("destinationId") as string) : undefined;
  if (!connector || !isResource(target?.get("type"))) return false;
  connector.set("access", access);
  return true;
}

export function removeConnectors(doc: Y.Doc, ids: string[]): void {
  doc.transact(() => {
    for (const id of ids) connectorsMap(doc).delete(id);
  });
}

/** The canvas as project-service stores it: every element and connector with all its fields. */
export function readCanvas(doc: Y.Doc): WorkflowCanvas {
  return {
    elements: elementsMap(doc).toJSON() as WorkflowCanvas["elements"],
    connectors: connectorsMap(doc).toJSON() as WorkflowCanvas["connectors"],
  };
}

export function positionsOf(doc: Y.Doc): Record<string, WorkflowPosition> {
  const positions: Record<string, WorkflowPosition> = {};
  for (const [id, element] of elementsMap(doc).entries()) {
    const raw = element.get("position") as Partial<WorkflowPosition> | undefined;
    if (typeof raw?.x === "number" && typeof raw?.y === "number") {
      positions[id] = { x: raw.x, y: raw.y };
    }
  }
  return positions;
}

// The canvas reads the document, not the REST view: an element a peer just added is only here.
export function graphOf(doc: Y.Doc): WorkflowGraph {
  const positions = positionsOf(doc);
  const elements: WorkflowDocElement[] = [];
  for (const [id, element] of elementsMap(doc).entries()) {
    const type = element.get("type");
    // An element type this version does not know is skipped, as project-service does.
    if (typeof type !== "string" || !ELEMENT_TYPES.has(type)) continue;
    const kind = type as WorkflowElementType;
    elements.push({
      id,
      type: kind,
      position: positions[id] ?? { x: 0, y: 0 },
      refId: kind === "actor" ? undefined : asString(element.get(REF_FIELD[kind])),
      endpointKey: kind === "externalTool" ? asString(element.get("endpointKey")) : undefined,
      eventType: kind === "event" ? asString(element.get("eventType")) : undefined,
      name: kind === "actor" ? asString(element.get("name")) : undefined,
      description: kind === "actor" ? asString(element.get("description")) : undefined,
    });
  }

  const known = new Set(elements.map((element) => element.id));
  const connectors: WorkflowDocConnector[] = [];
  for (const [id, connector] of connectorsMap(doc).entries()) {
    const originId = asString(connector.get("originId"));
    const destinationId = asString(connector.get("destinationId"));
    if (originId && destinationId && known.has(originId) && known.has(destinationId)) {
      const access = connector.get("access");
      connectors.push({ id, originId, destinationId, ...(access === "read" || access === "readwrite" ? { access } : {}) });
    }
  }

  return { elements, connectors };
}
