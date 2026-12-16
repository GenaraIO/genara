import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkRoleAccess,
  mkProcess,
  mkVariable,
  mkEndpoint,
  mkDataType,
  mkWorkflow,
  mkEvent,
  mkEvtEl,
  mkProcEl,
  mkConn,
  mkAccess,
  mkNamedActorAccess,
} from "./test-helpers.js";

describe("ServiceProvider", () => {
  let api: ProjectSpecificationAPI;
  const SVC = "svc-1";

  beforeEach(() => {
    api = freshAPI();
    api.serviceProvider.add(SVC, mkService("UserService"));
  });

  it("adds and retrieves a service", () => {
    expect(api.serviceProvider.get(SVC).name).toBe("UserService");
  });

  it("list returns all services", () => {
    api.serviceProvider.add("svc-2", mkService("OrderService"));
    expect(Object.keys(api.serviceProvider.list())).toHaveLength(2);
  });

  it("findByName returns partial matches", () => {
    api.serviceProvider.add("svc-2", mkService("OrderService"));
    expect(Object.keys(api.serviceProvider.findByName("service"))).toHaveLength(
      2,
    );
    expect(Object.keys(api.serviceProvider.findByName("user"))).toHaveLength(1);
  });

  it("canDelete returns false when processes exist for the service", () => {
    api.processProvider.add("proc-1", mkProcess("handle", SVC));
    expect(api.serviceProvider.canDelete(SVC).canDelete).toBe(false);
  });

  it("delete removes the service", () => {
    api.serviceProvider.delete(SVC);
    expect(() => api.serviceProvider.get(SVC)).toThrow();
  });

  it("count is correct", () => {
    expect(api.serviceProvider.count()).toBe(1);
  });

  it("throws when getting a non-existent service", () => {
    expect(() => api.serviceProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate service name", () => {
    expect(() =>
      api.serviceProvider.add("svc-2", mkService("UserService")),
    ).toThrow();
  });

  it("findByVariable returns services associated with a variable", () => {
    api.variableProvider.add(mkVariable("DB_URL"));
    api.project.variableServiceAssociations["assoc-1"] = {
      serviceId: SVC,
      variableId: "DB_URL",
    };
    const result = api.serviceProvider.findByVariable("DB_URL");
    expect(Object.keys(result)).toContain(SVC);
  });

  it("findByVariable returns empty when no association exists for the variable", () => {
    api.variableProvider.add(mkVariable("UNUSED_VAR"));
    const result = api.serviceProvider.findByVariable("UNUSED_VAR");
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("findByService returns empty because processes belong to the same service", () => {
    api.processProvider.add("proc-1", mkProcess("handle", SVC));
    const result = api.serviceProvider.findByService(SVC);
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("findByDataType returns services that use a data type via endpoints", () => {
    api.dataTypeProvider.add(mkDataType("UserDTO"), "dt-1");
    api.endpointProvider.add("ep-1", {
      ...mkEndpoint("getUser", SVC),
      bodyDatatypeId: "dt-1",
    });
    const result = api.serviceProvider.findByDataType("dt-1");
    expect(Object.keys(result)).toContain(SVC);
  });

  it("findByEvent returns services that handle an event via processes in a workflow", () => {
    api.dataTypeProvider.add(mkDataType("Payload"), "dt-1");
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.processProvider.add("proc-1", mkProcess("handleUser", SVC));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl("evt-1"));
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl("proc-1"));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-evt", "el-proc"),
    );
    const result = api.serviceProvider.findByEvent("evt-1");
    expect(Object.keys(result)).toContain(SVC);
  });

  it("findAllowedServicesForEndpoint returns services granted access to an endpoint", () => {
    api.serviceProvider.add("svc-2", mkService("ClientService"));
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2", true));
    const result = api.serviceProvider.findAllowedServicesForEndpoint("ep-1");
    expect(Object.keys(result)).toContain("svc-2");
  });

  it("findAllowedServicesForEndpoint excludes denied services", () => {
    api.serviceProvider.add("svc-2", mkService("ClientService"));
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2", false));
    const result = api.serviceProvider.findAllowedServicesForEndpoint("ep-1");
    expect(Object.keys(result)).not.toContain("svc-2");
  });

  it("findAllowedServicesForEndpoint ignores ROLE entries", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.accessControlEntryProvider.add(mkRoleAccess("ep-1", "admin", true));
    expect(
      Object.keys(api.serviceProvider.findAllowedServicesForEndpoint("ep-1")),
    ).toHaveLength(0);
  });

  it("findAllowedServicesForEndpoint ignores NAMED_ACTOR entries (no Service to return)", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.accessControlEntryProvider.add(
      mkNamedActorAccess("ep-1", "World", true),
    );
    const result = api.serviceProvider.findAllowedServicesForEndpoint("ep-1");
    expect(Object.keys(result)).toHaveLength(0);
  });
});
