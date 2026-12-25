import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import {
  freshAPI,
  mkDataType,
  mkEvent,
  mkEndpoint,
  mkFunction,
  ep,
  ev,
  fn,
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

  it("canDelete is true, and names the connections a delete takes with it", () => {
    expect(api.eventProvider.canDelete(EVT).canDelete).toBe(true);
    api.endpointProvider.add("ep-1", mkEndpoint("createUser", "svc-1"));
    const id = api.connectionProvider.connect(ep("ep-1"), ev(EVT));
    expect(Object.keys(api.eventProvider.canDelete(EVT).connectionRefs)).toEqual([id]);
  });

  it("delete removes the event and its connections", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("createUser", "svc-1"));
    api.connectionProvider.connect(ep("ep-1"), ev(EVT));
    api.eventProvider.delete(EVT);
    expect(() => api.eventProvider.get(EVT)).toThrow();
    expect(api.connectionProvider.count()).toBe(0);
  });
  it("throws when adding a duplicate event name", () => {
    expect(() =>
      api.eventProvider.add("evt-2", mkEvent("UserCreated", DT)),
    ).toThrow();
  });

  it("findByEndpoint finds the events an endpoint sends", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    api.connectionProvider.connect(ep("ep-1"), ev(EVT));
    expect(Object.keys(api.eventProvider.findByEndpoint("ep-1"))).toEqual([EVT]);
  });

  it("findByFunction finds the events a function sends or receives", () => {
    api.functionProvider.add("fn-1", mkFunction("handleSignup", "svc-1"));
    api.connectionProvider.connect(ev(EVT), fn("fn-1"));
    expect(Object.keys(api.eventProvider.findByFunction("fn-1"))).toEqual([EVT]);
  });

  it("findByService finds the events of a service's endpoints and functions", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("createUser", "svc-1"));
    api.connectionProvider.connect(ep("ep-1"), ev(EVT));
    expect(Object.keys(api.eventProvider.findByService("svc-1"))).toEqual([EVT]);
  });

  it("findByService returns empty when the service has no connected events", () => {
    const result = api.eventProvider.findByService("svc-unknown");
    expect(Object.keys(result)).toHaveLength(0);
  });
});
