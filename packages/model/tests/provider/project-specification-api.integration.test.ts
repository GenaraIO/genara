import { describe, it, expect } from "bun:test";
import { ProjectSpecificationAPI, type ProjectSpecification } from "@/index.js";
import { freshAPI } from "./test-helpers";

describe("ProjectSpecificationAPI", () => {
  it("initializes with all providers defined", () => {
    const api = freshAPI();
    expect(api.connectionProvider).toBeDefined();
    expect(api.dataTypeProvider).toBeDefined();
    expect(api.endpointProvider).toBeDefined();
    expect(api.eventProvider).toBeDefined();
    expect(api.fieldProvider).toBeDefined();
    expect(api.flowProvider).toBeDefined();
    expect(api.functionProvider).toBeDefined();
    expect(api.serviceProvider).toBeDefined();
    expect(api.variableProvider).toBeDefined();
  });

  it("shares the same project store across all providers", () => {
    const api = freshAPI();
    api.endpointProvider.add("ep-1", {
      name: "get",
      method: "GET",
      serviceId: "svc-1",
    } as any);
    expect(api.project.endpoints["ep-1"]).toBeDefined();
  });

  it("circular dependency: endpointProvider.dataTypeProvider is wired", () => {
    const api = freshAPI();
    expect(api.endpointProvider.dataTypeProvider).toBe(api.dataTypeProvider);
  });

  it("circular dependency: functionProvider.eventProvider is wired", () => {
    const api = freshAPI();
    expect(api.functionProvider.eventProvider).toBe(api.eventProvider);
  });

  it("one connection provider serves the flows, endpoints and functions", () => {
    const api = freshAPI();
    expect(api.flowProvider.connectionProvider).toBe(api.connectionProvider);
    expect(api.endpointProvider.connectionProvider).toBe(api.connectionProvider);
    expect(api.functionProvider.connectionProvider).toBe(api.connectionProvider);
  });

  it("accepts a pre-populated project map", () => {
    const proj: ProjectSpecification = {
      name: "Existing",
      slug: "existing",
      description: "",
      variables: {},
      dataTypes: {},
      derivations: {},
      fields: {},
      services: {},
      events: {},
      endpoints: {},
      functions: {},
      connections: {},
      flows: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
    };
    const api = new ProjectSpecificationAPI(proj);
    expect(api.project.name).toBe("Existing");
  });
});
