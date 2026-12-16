import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkWorkflow,
  mkEpEl,
  mkEvtEl,
  mkProcEl,
  mkConn,
  mkService,
  mkEndpoint,
  mkProcess,
} from "./test-helpers.js";

describe("WorkflowElementProvider", () => {
  let api: ProjectSpecificationAPI;
  const WF = "wf-1";

  beforeEach(() => {
    api = freshAPI();
    api.workflowProvider.add(WF, mkWorkflow("My Flow"));
  });

  it("adds an endpoint element and finds it by endpoint", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-1"));
    const result = api.workflowElementProvider.findByEndpoint(WF, "ep-1");
    expect(Object.keys(result)).toContain("el-1");
  });

  it("findByEndpoint returns empty for a different endpoint", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-1"));
    expect(
      Object.keys(api.workflowElementProvider.findByEndpoint(WF, "ep-99")),
    ).toHaveLength(0);
  });

  it("adds an event element and finds it by event", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEvtEl("evt-1"));
    const result = api.workflowElementProvider.findByEvent(WF, "evt-1");
    expect(Object.keys(result)).toContain("el-1");
  });

  it("findByEvent returns empty for a different event", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEvtEl("evt-1"));
    expect(
      Object.keys(api.workflowElementProvider.findByEvent(WF, "evt-99")),
    ).toHaveLength(0);
  });

  it("finds a cron job element by its cron job id, and nothing for another", () => {
    api.workflowElementProvider.add(WF, "el-1", {
      type: "cronJob",
      cronJobId: "nightly",
      position: { x: 0, y: 0 },
    });
    api.workflowElementProvider.add(WF, "el-2", mkEvtEl("nightly"));

    expect(
      Object.keys(api.workflowElementProvider.findByCronJob(WF, "nightly")),
    ).toEqual(["el-1"]);
    expect(
      Object.keys(api.workflowElementProvider.findByCronJob(WF, "weekly")),
    ).toHaveLength(0);
  });

  it("adds a process element and finds it by process", () => {
    api.workflowElementProvider.add(WF, "el-1", mkProcEl("proc-1"));
    const result = api.workflowElementProvider.findByProcess(WF, "proc-1");
    expect(Object.keys(result)).toContain("el-1");
  });

  it("findByProcess returns empty for a different process", () => {
    api.workflowElementProvider.add(WF, "el-1", mkProcEl("proc-1"));
    expect(
      Object.keys(api.workflowElementProvider.findByProcess(WF, "proc-99")),
    ).toHaveLength(0);
  });

  it("remove deletes the element and its connected connectors", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-1"));
    api.workflowElementProvider.add(WF, "el-2", mkProcEl("proc-1"));
    api.workflowConnectorProvider.add(WF, "conn-1", mkConn("el-1", "el-2"));

    api.workflowElementProvider.remove(WF, "el-1");

    expect(api.workflowElementProvider.findByEndpoint(WF, "ep-1")).toEqual({});
    expect(api.workflowProvider.get(WF).connectors).toEqual({});
  });

  it("throws when adding a duplicate element ID", () => {
    api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-1"));
    expect(() =>
      api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-2")),
    ).toThrow();
  });

  it("findByService returns endpoint elements belonging to the service", () => {
    api.project.services["svc-1"] = mkService("UserService");
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    api.workflowElementProvider.add(WF, "el-ep", mkEpEl("ep-1"));
    const result = api.workflowElementProvider.findByService(WF, "svc-1");
    expect(Object.keys(result)).toContain("el-ep");
  });

  it("findByService returns process elements belonging to the service", () => {
    api.project.services["svc-1"] = mkService("UserService");
    api.processProvider.add("proc-1", mkProcess("handle", "svc-1"));
    api.workflowElementProvider.add(WF, "el-proc", mkProcEl("proc-1"));
    const result = api.workflowElementProvider.findByService(WF, "svc-1");
    expect(Object.keys(result)).toContain("el-proc");
  });

  it("findByService returns empty when no elements belong to the service", () => {
    const result = api.workflowElementProvider.findByService(WF, "svc-unknown");
    expect(Object.keys(result)).toHaveLength(0);
  });
});
