import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkWorkflow,
  mkEpEl,
  mkProcEl,
  mkConn,
} from "./test-helpers.js";

describe("WorkflowConnectorProvider", () => {
  let api: ProjectSpecificationAPI;
  const WF = "wf-1";

  beforeEach(() => {
    api = freshAPI();
    api.workflowProvider.add(WF, mkWorkflow("My Flow"));
    api.workflowElementProvider.add(WF, "el-1", mkEpEl("ep-1"));
    api.workflowElementProvider.add(WF, "el-2", mkProcEl("proc-1"));
  });

  it("adds a connector and it appears in the workflow", () => {
    api.workflowConnectorProvider.add(WF, "conn-1", mkConn("el-1", "el-2"));
    const wfObj = api.workflowProvider.get(WF);

    expect(wfObj.connectors["conn-1"]).toBeDefined();
    expect(wfObj.connectors["conn-1"]!.originId).toBe("el-1");
    expect(wfObj.connectors["conn-1"]!.destinationId).toBe("el-2");
  });

  it("removes a connector", () => {
    api.workflowConnectorProvider.add(WF, "conn-1", mkConn("el-1", "el-2"));
    api.workflowConnectorProvider.remove(WF, "conn-1");
    const wfObj = api.workflowProvider.get(WF);
    expect(wfObj.connectors["conn-1"]).toBeUndefined();
  });

  it("throws when adding a duplicate connector ID", () => {
    api.workflowConnectorProvider.add(WF, "conn-1", mkConn("el-1", "el-2"));
    expect(() =>
      api.workflowConnectorProvider.add(WF, "conn-1", mkConn("el-2", "el-1")),
    ).toThrow();
  });
});
