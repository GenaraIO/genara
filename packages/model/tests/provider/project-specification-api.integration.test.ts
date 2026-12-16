import { describe, it, expect } from "bun:test";
import { ProjectSpecificationAPI, type ProjectSpecification } from "@/index.js";
import { freshAPI } from "./test-helpers";

describe("ProjectSpecificationAPI", () => {
  it("initializes with all providers defined", () => {
    const api = freshAPI();
    expect(api.accessControlEntryProvider).toBeDefined();
    expect(api.dataTypeProvider).toBeDefined();
    expect(api.endpointProvider).toBeDefined();
    expect(api.eventProvider).toBeDefined();
    expect(api.fieldProvider).toBeDefined();
    expect(api.processProvider).toBeDefined();
    expect(api.serviceProvider).toBeDefined();
    expect(api.variableProvider).toBeDefined();
    expect(api.workflowProvider).toBeDefined();
    expect(api.workflowElementProvider).toBeDefined();
    expect(api.workflowConnectorProvider).toBeDefined();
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

  it("circular dependency: endpointProvider.workflowElementProvider is wired", () => {
    const api = freshAPI();
    expect(api.endpointProvider.workflowElementProvider).toBe(
      api.workflowElementProvider,
    );
  });

  it("circular dependency: processProvider.eventProvider is wired", () => {
    const api = freshAPI();
    expect(api.processProvider.eventProvider).toBe(api.eventProvider);
  });

  it("circular dependency: processProvider.workflowElementProvider is wired", () => {
    const api = freshAPI();
    expect(api.processProvider.workflowElementProvider).toBe(
      api.workflowElementProvider,
    );
  });

  it("circular dependency: workflowProvider.endpointProvider is wired", () => {
    const api = freshAPI();
    expect(api.workflowProvider.endpointProvider).toBe(api.endpointProvider);
  });

  it("circular dependency: workflowProvider.processProvider is wired", () => {
    const api = freshAPI();
    expect(api.workflowProvider.processProvider).toBe(api.processProvider);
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
      workflows: {},
      processes: {},
      accessControlAllowList: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
    };
    const api = new ProjectSpecificationAPI(proj);
    expect(api.project.name).toBe("Existing");
  });
});
