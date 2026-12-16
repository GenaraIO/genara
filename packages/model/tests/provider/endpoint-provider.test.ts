import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkEndpoint,
  mkWorkflow,
  mkEpEl,
  mkDataType,
  mkEvent,
  mkEvtEl,
  mkProcEl,
  mkConn,
  mkProcess,
  mkAccess,
} from "./test-helpers.js";

describe("EndpointProvider", () => {
  let api: ProjectSpecificationAPI;
  const SVC = "svc-1";
  const EP = "ep-1";

  beforeEach(() => {
    api = freshAPI();
    api.project.services[SVC] = mkService("UserService");
    api.endpointProvider.add(EP, mkEndpoint("getUser", SVC, "GET"));
  });

  it("adds and retrieves an endpoint", () => {
    expect(api.endpointProvider.get(EP).name).toBe("getUser");
  });

  it("list returns all endpoints", () => {
    api.endpointProvider.add("ep-2", mkEndpoint("createUser", SVC, "POST"));
    expect(Object.keys(api.endpointProvider.list())).toHaveLength(2);
  });

  it("findByService returns only endpoints for that service", () => {
    api.project.services["svc-2"] = mkService("OtherService");
    api.endpointProvider.add("ep-2", mkEndpoint("other", "svc-2"));
    expect(Object.keys(api.endpointProvider.findByService(SVC))).toHaveLength(
      1,
    );
  });

  it("findByMethod returns matching endpoints", () => {
    api.endpointProvider.add("ep-2", mkEndpoint("createUser", SVC, "POST"));
    expect(Object.keys(api.endpointProvider.findByMethod("GET"))).toHaveLength(
      1,
    );
    expect(Object.keys(api.endpointProvider.findByMethod("POST"))).toHaveLength(
      1,
    );
  });

  it("findByName returns partial matches", () => {
    api.endpointProvider.add("ep-2", mkEndpoint("createUser", SVC, "POST"));
    expect(Object.keys(api.endpointProvider.findByName("user"))).toHaveLength(
      2,
    );
    expect(Object.keys(api.endpointProvider.findByName("get"))).toHaveLength(1);
  });

  it("canDelete returns true when no workflow references exist", () => {
    expect(api.endpointProvider.canDelete(EP).canDelete).toBe(true);
  });

  it("canDelete returns false when a workflow references the endpoint", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1");
    api.workflowElementProvider.add("wf-1", "wfe-1", mkEpEl(EP));
    expect(api.endpointProvider.canDelete(EP).canDelete).toBe(false);
  });

  it("delete removes the endpoint", () => {
    api.endpointProvider.delete(EP);
    expect(() => api.endpointProvider.get(EP)).toThrow();
  });

  it("delete throws when workflow references exist", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1").elements["el-1"] = mkEpEl(EP);
    expect(() => api.endpointProvider.delete(EP)).toThrow();
  });

  it("count is correct", () => {
    expect(api.endpointProvider.count()).toBe(1);
    api.endpointProvider.add("ep-2", mkEndpoint("createUser", SVC, "POST"));
    expect(api.endpointProvider.count()).toBe(2);
  });

  it("countByService counts only for that service", () => {
    expect(api.endpointProvider.countByService(SVC)).toBe(1);
    expect(api.endpointProvider.countByService("svc-other")).toBe(0);
  });

  it("throws when getting a non-existent endpoint", () => {
    expect(() => api.endpointProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate name+method+service combo", () => {
    expect(() =>
      api.endpointProvider.add("ep-2", mkEndpoint("getUser", SVC, "GET")),
    ).toThrow();
  });

  it("throws when adding a duplicate endpoint ID", () => {
    expect(() =>
      api.endpointProvider.add(EP, mkEndpoint("other", SVC, "POST")),
    ).toThrow();
  });

  it("deleteByService removes all endpoints for that service", () => {
    api.endpointProvider.add("ep-2", mkEndpoint("createUser", SVC, "POST"));
    api.endpointProvider.deleteByService(SVC);
    expect(api.endpointProvider.countByService(SVC)).toBe(0);
  });

  it("findByDataType returns endpoints that use a specific data type as request type", () => {
    api.dataTypeProvider.add(mkDataType("UserDTO"), "dt-1");
    api.endpointProvider.add("ep-2", {
      ...mkEndpoint("createUser", SVC, "POST"),
      bodyDatatypeId: "dt-1",
    });
    const result = api.endpointProvider.findByDataType("dt-1");
    expect(Object.keys(result)).toContain("ep-2");
    expect(Object.keys(result)).not.toContain(EP);
  });

  it("findByEvent finds endpoints connected to an event via a workflow connector", () => {
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-ep", mkEpEl(EP));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl("evt-1"));
    api.workflowConnectorProvider.add("wf-1", "c-1", mkConn("el-ep", "el-evt"));
    const result = api.endpointProvider.findByEvent("evt-1");
    expect(Object.keys(result)).toContain(EP);
  });

  it("findAccessibleEndpointsForService returns endpoints the service is allowed to access", () => {
    api.accessControlEntryProvider.add(mkAccess(EP, SVC, true));
    const result = api.endpointProvider.findAccessibleEndpointsForService(SVC);
    expect(Object.keys(result)).toContain(EP);
  });

  it("findAccessibleEndpointsForService excludes denied entries", () => {
    api.accessControlEntryProvider.add(mkAccess(EP, SVC, false));
    const result = api.endpointProvider.findAccessibleEndpointsForService(SVC);
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("findByProcess finds endpoints connected to a process via a workflow connector", () => {
    api.processProvider.add("proc-1", mkProcess("handle", SVC));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-ep", mkEpEl(EP));
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl("proc-1"));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-proc", "el-ep"),
    );
    const result = api.endpointProvider.findByProcess("proc-1");
    expect(Object.keys(result)).toContain(EP);
  });
});
