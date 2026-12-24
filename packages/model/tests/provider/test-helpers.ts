import { ProjectSpecificationAPI, type ElementRef, type ProjectSpecification } from "@/index.js";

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
    functions: {},
    connections: {},
    flows: {},
    actors: {},
    workloads: {},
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

export const mkFunction = (name: string, serviceId: string) =>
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

export const mkFlow = (name: string) => ({ name, nodes: {}, edges: {} }) as any;

export const ep = (id: string): ElementRef => ({ type: "endpoint", id: id });
export const fn = (id: string): ElementRef => ({ type: "function", id: id });
export const ev = (id: string): ElementRef => ({ type: "event", id: id });
export const actorRef = (id: string): ElementRef => ({ type: "actor", id: id });
