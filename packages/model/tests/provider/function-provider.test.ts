import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkFunction,
  mkFlow,
  mkEvent,
  mkEndpoint,
  mkDataType,
  ep,
  ev,
  fn,
} from "./test-helpers.js";

describe("FunctionProvider", () => {
  let api: ProjectSpecificationAPI;
  const SVC = "svc-1";
  const FN = "fn-1";

  beforeEach(() => {
    api = freshAPI();
    api.project.services[SVC] = mkService("UserService");
    api.functionProvider.add(FN, mkFunction("handleSignup", SVC));
  });

  it("adds and retrieves a function", () => {
    expect(api.functionProvider.get(FN).name).toBe("handleSignup");
  });

  it("list returns all functions", () => {
    api.functionProvider.add("fn-2", mkFunction("handleLogin", SVC));
    expect(Object.keys(api.functionProvider.list())).toHaveLength(2);
  });

  it("findByService returns only functions for that service", () => {
    api.project.services["svc-2"] = mkService("Other");
    api.functionProvider.add("fn-2", mkFunction("otherFn", "svc-2"));
    expect(Object.keys(api.functionProvider.findByService(SVC))).toHaveLength(1);
  });

  it("findByName returns partial matches", () => {
    api.functionProvider.add("fn-2", mkFunction("handleLogin", SVC));
    expect(Object.keys(api.functionProvider.findByName("handle"))).toHaveLength(
      2,
    );
    expect(Object.keys(api.functionProvider.findByName("signup"))).toHaveLength(
      1,
    );
  });

  it("findByDescription returns partial matches", () => {
    expect(
      Object.keys(api.functionProvider.findByDescription("desc")),
    ).toHaveLength(1);
    expect(
      Object.keys(api.functionProvider.findByDescription("nope")),
    ).toHaveLength(0);
  });

  it("canDelete is true, and names the connections a delete takes with it", () => {
    expect(api.functionProvider.canDelete(FN)).toEqual({ canDelete: true, connectionRefs: {} });
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    const id = api.connectionProvider.connect(ep("ep-1"), fn(FN));
    expect(Object.keys(api.functionProvider.canDelete(FN).connectionRefs)).toEqual([id]);
  });

  it("delete removes the function, its connections and its nodes in every flow", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    const id = api.connectionProvider.connect(ep("ep-1"), fn(FN));
    api.flowProvider.set("f-1", mkFlow("Flow"));
    api.flowProvider.draw("f-1", id);
    api.functionProvider.delete(FN);
    expect(() => api.functionProvider.get(FN)).toThrow();
    expect(api.connectionProvider.count()).toBe(0);
    expect(Object.keys(api.flowProvider.get("f-1").edges)).toEqual([]);
  });

  it("count is correct", () => {
    expect(api.functionProvider.count()).toBe(1);
  });

  it("countByService counts only for that service", () => {
    expect(api.functionProvider.countByService(SVC)).toBe(1);
    expect(api.functionProvider.countByService("other")).toBe(0);
  });

  it("throws when getting a non-existent function", () => {
    expect(() => api.functionProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate function name", () => {
    expect(() =>
      api.functionProvider.add("fn-2", mkFunction("handleSignup", SVC)),
    ).toThrow();
  });

  it("findByEndpoint finds the functions connected to an endpoint", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.connectionProvider.connect(ep("ep-1"), fn(FN));
    expect(Object.keys(api.functionProvider.findByEndpoint("ep-1"))).toEqual([FN]);
  });

  it("findByEvent finds the functions that receive an event", () => {
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.connectionProvider.connect(ev("evt-1"), fn(FN));
    expect(Object.keys(api.functionProvider.findByEvent("evt-1"))).toEqual([FN]);
  });

  it("findByDataType finds the functions that take or return the type, or handle an event carrying it", () => {
    api.dataTypeProvider.add(mkDataType("Payload"), "dt-payload");
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-payload");
    api.connectionProvider.connect(ev("evt-1"), fn(FN));
    api.functionProvider.add("fn-2", { ...mkFunction("typed", SVC), outputDataTypeId: "dt-payload" });
    expect(Object.keys(api.functionProvider.findByDataType("dt-payload")).sort()).toEqual([FN, "fn-2"]);
  });
});
