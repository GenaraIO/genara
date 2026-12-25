import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkEndpoint,
  mkFlow,
  mkDataType,
  mkEvent,
  mkFunction,
  ep,
  ev,
  fn,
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

  it("canDelete is true, and names the connections a delete takes with it", () => {
    expect(api.endpointProvider.canDelete(EP)).toEqual({ canDelete: true, connectionRefs: {} });
    api.project.services["svc-2"] = mkService("Other");
    api.endpointProvider.add("ep-2", mkEndpoint("other", "svc-2"));
    const id = api.connectionProvider.connect(ep("ep-2"), ep(EP));
    expect(Object.keys(api.endpointProvider.canDelete(EP).connectionRefs)).toEqual([id]);
  });

  it("delete removes the endpoint, its connections and its nodes and edges in every flow", () => {
    api.endpointProvider.add("ep-2", mkEndpoint("other", SVC, "POST"));
    const id = api.connectionProvider.connect(ep("ep-2"), ep(EP));
    api.flowProvider.set("f-1", mkFlow("Flow"));
    api.flowProvider.draw("f-1", id);
    api.endpointProvider.delete(EP);
    expect(() => api.endpointProvider.get(EP)).toThrow();
    expect(api.connectionProvider.list()).toEqual({});
    expect(Object.values(api.flowProvider.get("f-1").nodes).map((node) => node.ref.id)).toEqual(["ep-2"]);
    expect(api.flowProvider.get("f-1").edges).toEqual({});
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

  it("findByEvent finds the endpoints that send an event", () => {
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.connectionProvider.connect(ep(EP), ev("evt-1"));
    expect(Object.keys(api.endpointProvider.findByEvent("evt-1"))).toEqual([EP]);
  });

  it("findAccessibleEndpointsForService returns the endpoints of other services the service may call", () => {
    api.project.services["svc-2"] = mkService("Caller");
    api.functionProvider.add("fn-1", mkFunction("call", "svc-2"));
    expect(api.endpointProvider.findAccessibleEndpointsForService("svc-2")).toEqual({});
    api.connectionProvider.connect(fn("fn-1"), ep(EP));
    expect(Object.keys(api.endpointProvider.findAccessibleEndpointsForService("svc-2"))).toEqual([EP]);
  });

  it("findByFunction finds the endpoints connected to a function in either direction", () => {
    api.functionProvider.add("fn-1", mkFunction("handle", SVC));
    api.connectionProvider.connect(fn("fn-1"), ep(EP));
    expect(Object.keys(api.endpointProvider.findByFunction("fn-1"))).toEqual([EP]);
  });
});
