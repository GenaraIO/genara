import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkProcess,
  mkWorkflow,
  mkProcEl,
  mkEpEl,
  mkEvtEl,
  mkEvent,
  mkEndpoint,
  mkConn,
  mkDataType,
} from "./test-helpers.js";

describe("ProcessProvider", () => {
  let api: ProjectSpecificationAPI;
  const SVC = "svc-1";
  const PROC = "proc-1";

  beforeEach(() => {
    api = freshAPI();
    api.project.services[SVC] = mkService("UserService");
    api.processProvider.add(PROC, mkProcess("handleSignup", SVC));
  });

  it("adds and retrieves a process", () => {
    expect(api.processProvider.get(PROC).name).toBe("handleSignup");
  });

  it("list returns all processes", () => {
    api.processProvider.add("proc-2", mkProcess("handleLogin", SVC));
    expect(Object.keys(api.processProvider.list())).toHaveLength(2);
  });

  it("findByService returns only processes for that service", () => {
    api.project.services["svc-2"] = mkService("Other");
    api.processProvider.add("proc-2", mkProcess("otherProc", "svc-2"));
    expect(Object.keys(api.processProvider.findByService(SVC))).toHaveLength(1);
  });

  it("findByName returns partial matches", () => {
    api.processProvider.add("proc-2", mkProcess("handleLogin", SVC));
    expect(Object.keys(api.processProvider.findByName("handle"))).toHaveLength(
      2,
    );
    expect(Object.keys(api.processProvider.findByName("signup"))).toHaveLength(
      1,
    );
  });

  it("findByDescription returns partial matches", () => {
    expect(
      Object.keys(api.processProvider.findByDescription("desc")),
    ).toHaveLength(1);
    expect(
      Object.keys(api.processProvider.findByDescription("nope")),
    ).toHaveLength(0);
  });

  it("canDelete returns true when no workflow references exist", () => {
    expect(api.processProvider.canDelete(PROC).canDelete).toBe(true);
  });

  it("canDelete returns false when a workflow references the process", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1").elements["el-1"] = mkProcEl(PROC);
    expect(api.processProvider.canDelete(PROC).canDelete).toBe(false);
  });

  it("delete removes the process", () => {
    api.processProvider.delete(PROC);
    expect(() => api.processProvider.get(PROC)).toThrow();
  });

  it("delete throws when workflow references exist", () => {
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1").elements["el-1"] = mkProcEl(PROC);
    expect(() => api.processProvider.delete(PROC)).toThrow();
  });

  it("count is correct", () => {
    expect(api.processProvider.count()).toBe(1);
  });

  it("countByService counts only for that service", () => {
    expect(api.processProvider.countByService(SVC)).toBe(1);
    expect(api.processProvider.countByService("other")).toBe(0);
  });

  it("throws when getting a non-existent process", () => {
    expect(() => api.processProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate process name", () => {
    expect(() =>
      api.processProvider.add("proc-2", mkProcess("handleSignup", SVC)),
    ).toThrow();
  });

  it("findByEndpoint finds processes connected to an endpoint via workflow", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1");
    api.workflowElementProvider.add("wf-1", "el-ep", mkEpEl("ep-1"));
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl(PROC));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-ep", "el-proc"),
    );
    const result = api.processProvider.findByEndpoint("ep-1");
    expect(Object.keys(result)).toContain(PROC);
  });

  it("findByEvent finds processes connected to an event via workflow", () => {
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowProvider.get("wf-1");

    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl("evt-1"));
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl(PROC));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-evt", "el-proc"),
    );
    const result = api.processProvider.findByEvent("evt-1");
    expect(Object.keys(result)).toContain(PROC);
  });

  it("findByDataType finds processes handling events that use the data type", () => {
    api.dataTypeProvider.add(mkDataType("Payload"), "dt-payload");
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-payload");
    api.workflowProvider.add("wf-1", mkWorkflow("Flow"));
    api.workflowElementProvider.add("wf-1", "el-evt", mkEvtEl("evt-1"));
    api.workflowElementProvider.add("wf-1", "el-proc", mkProcEl(PROC));
    api.workflowConnectorProvider.add(
      "wf-1",
      "c-1",
      mkConn("el-evt", "el-proc"),
    );
    const result = api.processProvider.findByDataType("dt-payload");
    expect(Object.keys(result)).toContain(PROC);
  });
});
