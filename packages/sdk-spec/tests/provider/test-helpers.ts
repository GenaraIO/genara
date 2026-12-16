import { ProjectSpecificationAPI, type ProjectSpecification } from "@/index.js";

export function freshAPI(): ProjectSpecificationAPI {
  const project: ProjectSpecification = {
    name: "E-Commerce Platform",
    slug: "e-commerce-platfrom",
    createdAt: new Date("13.6.2026"),
    updatedAt: new Date("13.6.2026"),
    description: "A comprehensive ",
    variables: {},
    derivations: {},
    dataTypes: {},
    fields: {},
    services: {},
    events: {},
    endpoints: {},
    workflows: {},
    processes: {},
    accessControlAllowList: {},
    variableServiceAssociations: {},
    endpointResponseDataTypeAssociations: {},
    id: "p1",
  };
  const api = new ProjectSpecificationAPI(project);

  return api;
}

// Minimal stubs — shapes inferred from provider usage
export const mkService = (name: string) => ({ name, description: "" }) as any;

export const mkEndpoint = (name: string, serviceId: string, method = "GET") =>
  ({ name, method, serviceId }) as any;

export const mkEvent = (name: string, payloadDataTypeId: string) =>
  ({ name, payloadDataTypeId }) as any;

export const mkProcess = (name: string, serviceId: string) =>
  ({ name, description: "desc", serviceId }) as any;

export const mkDataType = (name: string, isPredefined = false) =>
  ({ name, isPredefined }) as any;

export const mkField = (
  name: string,
  parentDataTypeId: string,
  dataTypeId: string,
) => ({ name, parentDataTypeId, dataTypeId }) as any;

export const mkVariable = (name: string, value = "", kind = "plaintext") =>
  ({ name, value, kind }) as any;

export const mkWorkflow = (name: string) => ({
  name: name as string,
  description: "",
  elements: {} as any,
  connectors: {} as any,
});

export const mkEpEl = (endpointId: string) =>
  ({ type: "endpoint", endpointId }) as any;

export const mkProcEl = (processId: string) =>
  ({ type: "process", processId }) as any;

export const mkEvtEl = (eventId: string) => ({ type: "event", eventId }) as any;

export const mkConn = (originId: string, destinationId: string) =>
  ({ originId, destinationId }) as any;

export const mkAccess = (
  endpointId: string,
  serviceId: string,
  allowed = true,
) =>
  ({
    endpointId,
    actorType: "SERVICE",
    actorRef: serviceId,
    serviceId,
    allowed,
    description: "test",
  }) as any;

export const mkNamedActorAccess = (
  endpointId: string,
  actorRef: string,
  allowed = true,
) =>
  ({
    endpointId,
    actorType: "NAMED_ACTOR",
    actorRef,
    allowed,
    description: "test",
  }) as any;

export const mkRoleAccess = (
  endpointId: string,
  role: string,
  allowed = true,
) => ({ endpointId, actorType: "ROLE", actorRef: role, allowed }) as any;
