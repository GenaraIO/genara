import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkService,
  mkFunction,
  mkVariable,
  mkEndpoint,
  mkDataType,
  mkEvent,
  actorRef,
  ep,
  ev,
  fn,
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

  it("canDelete returns false when functions exist for the service", () => {
    api.functionProvider.add("fn-1", mkFunction("handle", SVC));
    expect(api.serviceProvider.canDelete(SVC).canDelete).toBe(false);
  });

  it("delete removes the service, its endpoints and its place in a workload", () => {
    api.serviceProvider.add("svc-2", mkService("Other"));
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.project.workloads = { w: { name: "app", serviceIds: [SVC, "svc-2"] } };
    api.serviceProvider.delete(SVC);
    expect(() => api.serviceProvider.get(SVC)).toThrow();
    expect(api.endpointProvider.count()).toBe(0);
    expect(api.project.workloads.w!.serviceIds).toEqual(["svc-2"]);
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

  it("findByService returns the other services a service is connected to", () => {
    api.serviceProvider.add("svc-2", mkService("Other"));
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.functionProvider.add("fn-1", mkFunction("handle", SVC));
    api.functionProvider.add("fn-2", mkFunction("call", "svc-2"));
    api.connectionProvider.connect(fn("fn-1"), ep("ep-1"));
    expect(Object.keys(api.serviceProvider.findByService(SVC))).toHaveLength(0);
    api.connectionProvider.connect(fn("fn-2"), ep("ep-1"));
    expect(Object.keys(api.serviceProvider.findByService(SVC))).toEqual(["svc-2"]);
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

  it("findByEvent returns the services that send or receive an event", () => {
    api.dataTypeProvider.add(mkDataType("Payload"), "dt-1");
    api.project.events["evt-1"] = mkEvent("UserCreated", "dt-1");
    api.functionProvider.add("fn-1", mkFunction("handleUser", SVC));
    api.connectionProvider.connect(ev("evt-1"), fn("fn-1"));
    expect(Object.keys(api.serviceProvider.findByEvent("evt-1"))).toEqual([SVC]);
  });

  it("findAllowedServicesForEndpoint returns the services a connection lets call, never an actor", () => {
    api.serviceProvider.add("svc-2", mkService("ClientService"));
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", SVC));
    api.functionProvider.add("fn-2", mkFunction("client", "svc-2"));
    api.project.actors = { world: { name: "World", identity: { kind: "public" } } };
    api.connectionProvider.connect(actorRef("world"), ep("ep-1"));
    expect(api.serviceProvider.findAllowedServicesForEndpoint("ep-1")).toEqual({});
    api.connectionProvider.connect(fn("fn-2"), ep("ep-1"));
    expect(Object.keys(api.serviceProvider.findAllowedServicesForEndpoint("ep-1"))).toEqual(["svc-2"]);
  });
});
