import type { EndpointResponse } from "@/features/endpoint";
import type { EventResponse } from "@/features/event";
import type { ProcessResponse } from "@/features/process";

export type ServiceTab = "overview" | "endpoints" | "types" | "model" | "events" | "processes" | "vars" | "plugins" | "settings";
export type ViewAllKind = "endpoints" | "types" | "events" | "deps";

export type ServiceActions = {
  goTab: (tab: ServiceTab) => void;
  openModal: (kind: ViewAllKind) => void;
  newEndpoint: () => void;
  openEndpoint: (endpoint: EndpointResponse) => void;
  newType: () => void;
  openType: (dataTypeId: string) => void;
  newEvent: () => void;
  openEvent: (event: EventResponse) => void;
  newProcess: () => void;
  openProcess: (process: ProcessResponse) => void;
  openService: (serviceId: string) => void;
  openWorkflow: (workflowId: string) => void;
  openDatabase: (databaseId: string) => void;
};
