import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkDataType,
  mkEvent,
  mkWorkflow,
  mkEvtEl,
  mkEpEl,
  mkProcEl,
  mkEndpoint,
  mkProcess,
  mkConn,
} from "./test-helpers.js";

describe("EventProvider", () => {
  let api: ProjectSpecificationAPI;
  const DT = "dt-1";
  const EVT = "evt-1";

  beforeEach(() => {
    api = freshAPI();
    api.project.dataTypes[DT] = mkDataType("UserPayload");
    api.eventProvider.add(EVT, mkEvent("UserCreated", DT));
  });

  it("adds and retrieves an event", () => {
    expect(api.eventProvider.get(EVT).name).toBe("UserCreated");
  });

  it("list returns all events", () => {
    api.eventProvider.add("evt-2", mkEvent("UserDeleted", DT));
    expect(Object.keys(api.eventProvider.list())).toHaveLength(2);
  });

  it("set updates event data", () => {
    api.eventProvider.set(EVT, mkEvent("UserUpdated", DT));
    expect(api.eventProvider.get(EVT).name).toBe("UserUpdated");
  });

  it("canDelete returns true when no workflow references exist", () => {
    expect(api.eventProvider.canDelete(EVT).canDelete).toBe(true);
  });

  it("canDelete returns false when a workflow references the event", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1").elements["el-1"] = mkEvtEl(EVT);
    expect(api.eventProvider.canDelete(EVT).canDelete).toBe(false);
  });

  it("delete removes the event", () => {
    api.eventProvider.delete(EVT);
    expect(() => api.eventProvider.get(EVT)).toThrow();
  });

  it("delete throws when workflow references exist", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1").elements["el-1"] = mkEvtEl(EVT);
    expect(() => api.eventProvider.delete(EVT)).toThrow();
  });

  it("findByDatatype returns events using a data type as payload", () => {
    api.eventProvider.add("evt-2", mkEvent("OtherEvent", "dt-other"));
    const result = api.eventProvider.findByDatatype(DT);
    expect(Object.keys(result)).toHaveLength(1);
    expect(Object.keys(result)).toContain(EVT);
  });

  it("findByName returns partial matches", () => {
    api.eventProvider.add("evt-2", mkEvent("UserDeleted", DT));
    expect(Object.keys(api.eventProvider.findByName("user"))).toHaveLength(2);
    expect(Object.keys(api.eventProvider.findByName("created"))).toHaveLength(
      1,
    );
  });

  it("count is correct", () => {
    expect(api.eventProvider.count()).toBe(1);
  });

  it("throws when getting a non-existent event", () => {
    expect(() => api.eventProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate event name", () => {
    expect(() =>
      api.eventProvider.add("evt-2", mkEvent("UserCreated", DT)),
    ).toThrow();
  });

  it("findByEndpoint finds events emitted by endpoint via workflow connector", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-ep", mkEpEl("ep-1"));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl(EVT));
    api.workflowConnectorProvider.add("wf-1", "c-1", mkConn("el-ep", "el-evt"));
    const result = api.eventProvider.findByEndpoint("ep-1");
    expect(Object.keys(result)).toContain(EVT);
  });

  it("findByProcess finds events connected to a process via workflow connector", () => {
    api.processProvider.add("proc-1", mkProcess("handleSignup", "svc-1"));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1");
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl("proc-1"));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl(EVT));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-proc", "el-evt"),
    );

    const result = api.eventProvider.findByProcess("proc-1");
    expect(Object.keys(result)).toContain(EVT);
  });

  it("findByService finds events emitted by endpoints of a service via workflow", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("createUser", "svc-1"));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-ep", mkEpEl("ep-1"));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl(EVT));
    api.workflowConnectorProvider.add("wf-1", "c-1", mkConn("el-ep", "el-evt"));
    const result = api.eventProvider.findByService("svc-1");
    expect(Object.keys(result)).toContain(EVT);
  });

  it("findByService returns empty when the service has no connected events", () => {
    const result = api.eventProvider.findByService("svc-unknown");
    expect(Object.keys(result)).toHaveLength(0);
  });
});
