import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkWorkflow,
  mkEpEl,
  mkEvtEl,
  mkProcEl,
  mkService,
  mkEndpoint,
  mkProcess,
} from "./test-helpers.js";

describe("WorkflowProvider", () => {
  let api: ProjectSpecificationAPI;
  const WF = "wf-1";

  beforeEach(() => {
    api = freshAPI();
    api.workflowProvider.add(WF, mkWorkflow("Checkout Flow"));
  });

  it("adds and retrieves a workflow", () => {
    expect(api.workflowProvider.get(WF).name).toBe("Checkout Flow");
  });

  it("list returns all workflows", () => {
    api.workflowProvider.add("wf-2", mkWorkflow("Login Flow"));
    expect(Object.keys(api.workflowProvider.list())).toHaveLength(2);
  });

  it("set updates workflow data", () => {
    api.workflowProvider.set(WF, mkWorkflow("Updated Flow"));
    expect(api.workflowProvider.get(WF).name).toBe("Updated Flow");
  });

  it("deletes a workflow", () => {
    api.workflowProvider.delete(WF);
    expect(api.workflowProvider.exists("Checkout Flow")).toBe(false);
  });

  it("findByName returns partial matches", () => {
    api.workflowProvider.add("wf-2", mkWorkflow("Login Flow"));
    expect(
      Object.keys(api.workflowProvider.findByName("checkout")),
    ).toHaveLength(1);
  });

  it("findByEndpoint finds workflows containing an endpoint element", () => {
    api.workflowProvider.get(WF);
    api.workflowElementProvider.add("wf-1", "el-1", mkEpEl("ep-1"));

    expect(
      Object.keys(api.workflowProvider.findByEndpoint("ep-1")),
    ).toHaveLength(1);
    expect(
      Object.keys(api.workflowProvider.findByEndpoint("ep-99")),
    ).toHaveLength(0);
  });

  it("findByEvent finds workflows containing an event element", () => {
    api.workflowProvider.get(WF);

    api.workflowElementProvider.add("wf-1", "el-ep", mkEvtEl("evt-1"));

    expect(Object.keys(api.workflowProvider.findByEvent("evt-1"))).toHaveLength(
      1,
    );
    expect(
      Object.keys(api.workflowProvider.findByEvent("evt-99")),
    ).toHaveLength(0);
  });

  it("findByProcess finds workflows containing a process element", () => {
    const wfObj = api.workflowProvider.get(WF);
    api.workflowElementProvider.add("wf-1", "el-1", mkProcEl("proc-1"));
    expect(
      Object.keys(api.workflowProvider.findByProcess("proc-1")),
    ).toHaveLength(1);
    expect(
      Object.keys(api.workflowProvider.findByProcess("proc-99")),
    ).toHaveLength(0);
  });

  it("count reflects number of workflows", () => {
    expect(api.workflowProvider.count()).toBe(1);
    api.workflowProvider.add("wf-2", mkWorkflow("Other"));
    expect(api.workflowProvider.count()).toBe(2);
  });

  it("throws when getting a non-existent workflow", () => {
    expect(() => api.workflowProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate workflow name", () => {
    expect(() =>
      api.workflowProvider.add("wf-2", mkWorkflow("Checkout Flow")),
    ).toThrow();
  });

  it("throws when adding a duplicate workflow ID", () => {
    expect(() =>
      api.workflowProvider.add(WF, mkWorkflow("New Name")),
    ).toThrow();
  });

  it("findByDescription returns partial description matches", () => {
    api.workflowProvider.add("wf-2", {
      ...mkWorkflow("Payment Flow"),
      description: "handles payment processing",
    });
    const result = api.workflowProvider.findByDescription("payment");
    expect(Object.keys(result)).toContain("wf-2");
    expect(Object.keys(result)).not.toContain(WF);
  });

  it("findByDescription returns empty when no workflow matches", () => {
    const result = api.workflowProvider.findByDescription("nonexistent");
    expect(Object.keys(result)).toHaveLength(0);
  });

  it("findByService finds workflows containing an endpoint of that service", () => {
    api.project.services["svc-1"] = mkService("UserService");
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    api.workflowElementProvider.add(WF, "el-ep", mkEpEl("ep-1"));
    const result = api.workflowProvider.findByService("svc-1");
    expect(Object.keys(result)).toContain(WF);
  });

  it("findByService finds workflows containing a process of that service", () => {
    api.project.services["svc-1"] = mkService("UserService");
    api.processProvider.add("proc-1", mkProcess("handle", "svc-1"));
    api.workflowElementProvider.add(WF, "el-proc", mkProcEl("proc-1"));
    const result = api.workflowProvider.findByService("svc-1");
    expect(Object.keys(result)).toContain(WF);
  });

  it("findByService returns empty when no workflow references the service", () => {
    const result = api.workflowProvider.findByService("svc-unknown");
    expect(Object.keys(result)).toHaveLength(0);
  });
});
