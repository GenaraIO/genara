import type { EndpointResponse } from "@/features/endpoint";
import type { EventResponse } from "@/features/event";
import type { FunctionResponse } from "@/features/function";

export type ServiceTab = "overview" | "endpoints" | "types" | "model" | "events" | "functions" | "vars" | "plugins" | "settings";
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
  newFunction: () => void;
  openFunction: (fn: FunctionResponse) => void;
  openService: (serviceId: string) => void;
  openFlow: (flowId: string) => void;
  openDatabase: (databaseId: string) => void;
};
