import * as Y from "yjs";
import type {
  WorkflowElementResponse,
  WorkflowPalette,
  WorkflowResponse,
} from "@core/schemas/workflow";
import type { EndpointResponse } from "@/features/endpoint";
import type { EventResponse } from "@/features/event";
import type { CronJobResponse, ProcessResponse } from "@/features/process";
import type { ServiceResponse } from "@/features/service";
// Not the barrel: it re-exports the canvas and modals, which a server route must not load.
import { CONNECTORS_KEY, ELEMENTS_KEY, positionsOf } from "@/features/workflow/doc";

export type MockWorkflow = WorkflowResponse & { state?: string };

// Fixed clientID like project-service, or two seeds of one workflow race for the same key.
const SEED_CLIENT_ID = 1;

const REF_FIELD = { endpoint: "endpointId", event: "eventId", process: "processId", database: "databaseId", service: "serviceId", externalTool: "toolId", cronJob: "cronJobId" } as const;

// Mock elements carry labels but no entities, so a synthetic id lets the palette resolve them.
const refOf = (element: WorkflowElementResponse): string =>
  element.refId ?? `mock-ref-${element.id}`;

function seed(workflow: WorkflowResponse): Uint8Array {
  const doc = new Y.Doc();
  doc.clientID = SEED_CLIENT_ID;
  const elements = doc.getMap<Y.Map<unknown>>(ELEMENTS_KEY);
  for (const element of workflow.elements) {
    const map = new Y.Map<unknown>();
    elements.set(element.id, map);
    map.set("type", element.type);
    map.set("position", element.position);
    if (element.type === "actor") {
      map.set("name", element.label);
      if (element.detail) map.set("description", element.detail);
    } else if (!element.missing) {
      map.set(REF_FIELD[element.type], refOf(element));
      if (element.eventType) map.set("eventType", element.eventType);
    }
  }
  const connectors = doc.getMap<Y.Map<unknown>>(CONNECTORS_KEY);
  for (const connector of workflow.connectors) {
    const map = new Y.Map<unknown>();
    connectors.set(connector.id, map);
    map.set("originId", connector.originId);
    map.set("destinationId", connector.destinationId);
  }
  const state = Y.encodeStateAsUpdate(doc);
  doc.destroy();
  return state;
}

const stateOf = (workflow: MockWorkflow): Uint8Array =>
  workflow.state ? new Uint8Array(Buffer.from(workflow.state, "base64")) : seed(workflow);

export const workflowView = ({ state: _state, ...view }: MockWorkflow): WorkflowResponse =>
  view;

export const loadWorkflowState = (workflow: MockWorkflow): string =>
  Buffer.from(stateOf(workflow)).toString("base64");

export function storeWorkflowState(workflow: MockWorkflow, incoming: string): number {
  const merged = Y.mergeUpdates([
    stateOf(workflow),
    new Uint8Array(Buffer.from(incoming, "base64")),
  ]);
  workflow.state = Buffer.from(merged).toString("base64");

  const doc = new Y.Doc();
  Y.applyUpdate(doc, merged);
  const positions = positionsOf(doc);
  doc.destroy();

  workflow.elements = workflow.elements.map((element) => ({
    ...element,
    position: positions[element.id] ?? element.position,
  }));
  workflow.updatedAt = new Date().toISOString();

  return merged.byteLength;
}

type CanvasEntries = Record<string, Record<string, unknown>>;

/** A saved canvas becomes the stored state, the way project-service writes its spec. */
export function saveWorkflowCanvas(workflow: MockWorkflow, canvas: { elements: CanvasEntries; connectors: CanvasEntries }): void {
  const doc = new Y.Doc();
  doc.clientID = SEED_CLIENT_ID;
  for (const [key, entries] of [[ELEMENTS_KEY, canvas.elements], [CONNECTORS_KEY, canvas.connectors]] as const) {
    const target = doc.getMap<Y.Map<unknown>>(key);
    for (const [id, fields] of Object.entries(entries)) {
      const map = new Y.Map<unknown>();
      target.set(id, map);
      for (const [field, value] of Object.entries(fields)) map.set(field, value);
    }
  }
  const state = Y.encodeStateAsUpdate(doc);
  const positions = positionsOf(doc);
  doc.destroy();
  workflow.state = Buffer.from(state).toString("base64");
  workflow.elements = workflow.elements
    .filter((element) => element.id in canvas.elements)
    .map((element) => ({ ...element, position: positions[element.id] ?? element.position }));
  workflow.updatedAt = new Date().toISOString();
}

export function workflowPalette(
  workflows: MockWorkflow[],
  sources: {
    services: ServiceResponse[];
    endpoints: EndpointResponse[];
    events: EventResponse[];
    processes: ProcessResponse[];
    cronJobs: CronJobResponse[];
  },
): WorkflowPalette {
  const serviceName = new Map(sources.services.map((service) => [service.id, service.name]));
  const palette: WorkflowPalette = {
    endpoints: sources.endpoints.map((endpoint) => ({
      id: endpoint.id,
      label: `${endpoint.method} ${endpoint.path}`,
      detail: serviceName.get(endpoint.serviceId),
      serviceId: endpoint.serviceId,
    })),
    events: sources.events.map((event) => ({ id: event.id, label: event.name })),
    processes: sources.processes.map((process) => ({
      id: process.id,
      label: process.name,
      detail: serviceName.get(process.serviceId),
      serviceId: process.serviceId,
    })),
    databases: [],
    tools: [],
    cronJobs: sources.cronJobs.map((cronJob) => ({ id: cronJob.id, label: cronJob.name, detail: `${cronJob.schedule} · ${cronJob.timezone}` })),
    services: sources.services.map((service) => ({ id: service.id, label: service.name, detail: "Service", serviceId: service.id })),
  };

  const key = { endpoint: "endpoints", event: "events", process: "processes", database: "databases", service: "services", externalTool: "tools", cronJob: "cronJobs" } as const;
  for (const workflow of workflows) {
    for (const element of workflow.elements) {
      if (element.type === "actor" || element.missing) continue;
      const list = palette[key[element.type]];
      const id = refOf(element);
      if (!list.some((entry) => entry.id === id)) {
        list.push({ id, label: element.label, detail: element.detail });
      }
    }
  }
  return palette;
}
