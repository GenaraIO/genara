import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "../../src/index.js";
import {
  freshAPI,
  mkAccess,
  mkNamedActorAccess,
  mkRoleAccess,
} from "./test-helpers.js";

describe("AccessControlEntryProvider", () => {
  let api: ProjectSpecificationAPI;

  beforeEach(() => {
    api = freshAPI();
  });

  it("adds and retrieves an entry", () => {
    const id = api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    expect(api.accessControlEntryProvider.get(id).allowed).toBe(true);
  });

  it("list returns all entries", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2"));
    expect(Object.keys(api.accessControlEntryProvider.list())).toHaveLength(2);
  });

  it("set updates an existing entry", () => {
    const id = api.accessControlEntryProvider.add(
      mkAccess("ep-1", "svc-1", true),
    );
    api.accessControlEntryProvider.set(id, mkAccess("ep-1", "svc-1", false));
    expect(api.accessControlEntryProvider.get(id).allowed).toBe(false);
  });

  it("delete removes an entry", () => {
    const id = api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.delete(id);
    expect(api.accessControlEntryProvider.exists(id)).toBe(false);
  });

  it("exists returns true for an existing entry", () => {
    const id = api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    expect(api.accessControlEntryProvider.exists(id)).toBe(true);
  });

  it("exists returns false for a missing entry", () => {
    expect(api.accessControlEntryProvider.exists("nope")).toBe(false);
  });

  it("findByEndpoint returns only entries for that endpoint", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-2", "svc-1"));
    const result = api.accessControlEntryProvider.findByEndpoint("ep-1");
    expect(Object.keys(result)).toHaveLength(1);
    expect(Object.values(result)[0]!.endpointId).toBe("ep-1");
  });

  it("findByService returns only entries for that service", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2"));
    const result = api.accessControlEntryProvider.findByService("svc-1");
    expect(Object.keys(result)).toHaveLength(1);
    expect(Object.values(result)[0]!.serviceId).toBe("svc-1");
  });

  it("isServiceAllowed returns true for an allowed entry", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1", true));
    expect(
      api.accessControlEntryProvider.isServiceAllowed("ep-1", "svc-1"),
    ).toBe(true);
  });

  it("isServiceAllowed returns false for a denied entry", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1", false));
    expect(
      api.accessControlEntryProvider.isServiceAllowed("ep-1", "svc-1"),
    ).toBe(false);
  });

  it("isServiceAllowed returns false when entry does not exist", () => {
    expect(
      api.accessControlEntryProvider.isServiceAllowed("ep-1", "svc-1"),
    ).toBe(false);
  });

  it("getByEndpointAndService returns the entry when it exists", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    const entry = api.accessControlEntryProvider.getByEndpointAndService(
      "ep-1",
      "svc-1",
    );
    expect(entry).toBeDefined();
  });

  it("getByEndpointAndService returns undefined when entry does not exist", () => {
    expect(
      api.accessControlEntryProvider.getByEndpointAndService("ep-1", "svc-1"),
    ).toBeUndefined();
  });

  it("findByDescription returns partial description matches", () => {
    api.accessControlEntryProvider.set("id-1", {
      endpointId: "ep-1",
      serviceId: "svc-1",
      allowed: true,
      description: "admin access",
    } as any);
    api.accessControlEntryProvider.set("id-2", {
      endpointId: "ep-1",
      serviceId: "svc-2",
      allowed: true,
      description: "read only",
    } as any);
    const result = api.accessControlEntryProvider.findByDescription("admin");
    expect(Object.keys(result)).toHaveLength(1);
  });

  it("deleteEndpointEntries removes all entries for an endpoint", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2"));
    api.accessControlEntryProvider.add(mkAccess("ep-2", "svc-1"));
    api.accessControlEntryProvider.deleteEndpointEntries("ep-1");
    expect(
      Object.keys(api.accessControlEntryProvider.findByEndpoint("ep-1")),
    ).toHaveLength(0);
    expect(
      Object.keys(api.accessControlEntryProvider.findByEndpoint("ep-2")),
    ).toHaveLength(1);
  });

  it("deleteServiceEntries removes all entries for a service", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-2", "svc-1"));
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-2"));
    api.accessControlEntryProvider.deleteServiceEntries("svc-1");
    expect(
      Object.keys(api.accessControlEntryProvider.findByService("svc-1")),
    ).toHaveLength(0);
    expect(
      Object.keys(api.accessControlEntryProvider.findByService("svc-2")),
    ).toHaveLength(1);
  });

  it("count returns the correct number of entries", () => {
    expect(api.accessControlEntryProvider.count()).toBe(0);
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    expect(api.accessControlEntryProvider.count()).toBe(1);
  });

  it("generateId produces a deterministic id matching add", () => {
    const generated = api.accessControlEntryProvider.generateId(
      "ep-1",
      "svc-1",
    );
    const addedId = api.accessControlEntryProvider.add(
      mkAccess("ep-1", "svc-1"),
    );
    expect(generated).toBe(addedId);
  });

  it("generateActorId is deterministic per actor and never collides with the service id", () => {
    const named = api.accessControlEntryProvider.generateActorId(
      "ep-1",
      "NAMED_ACTOR",
      "Visitor",
    );
    expect(
      api.accessControlEntryProvider.generateActorId(
        "ep-1",
        "NAMED_ACTOR",
        "Visitor",
      ),
    ).toBe(named);
    expect(
      api.accessControlEntryProvider.generateActorId(
        "ep-1",
        "SERVICE",
        "svc-1",
      ),
    ).toBe(api.accessControlEntryProvider.generateId("ep-1", "svc-1"));
    expect(named).not.toBe(
      api.accessControlEntryProvider.generateActorId(
        "ep-1",
        "NAMED_ACTOR",
        "Admin",
      ),
    );
  });

  it("delete returns false for a non-existent entry", () => {
    expect(api.accessControlEntryProvider.delete("nope")).toBe(false);
  });

  it("findByDescription ignores entries without a description", () => {
    api.accessControlEntryProvider.set("id-1", {
      endpointId: "ep-1",
      serviceId: "svc-1",
      allowed: true,
    } as any);
    expect(
      Object.keys(api.accessControlEntryProvider.findByDescription("admin")),
    ).toHaveLength(0);
  });

  it("throws when getting a non-existent entry", () => {
    expect(() => api.accessControlEntryProvider.get("nope")).toThrow();
  });

  it("throws when endpointId or actorRef is missing on add", () => {
    expect(() =>
      api.accessControlEntryProvider.add({
        endpointId: "",
        actorType: "SERVICE",
        actorRef: "",
        allowed: true,
        description: "",
      } as any),
    ).toThrow();
  });

  it("adds and finds a NAMED_ACTOR entry (e.g. World) via findByActor", () => {
    api.accessControlEntryProvider.add(mkNamedActorAccess("ep-1", "World"));
    const result = api.accessControlEntryProvider.findByActor(
      "NAMED_ACTOR",
      "World",
    );
    expect(Object.keys(result)).toHaveLength(1);
    expect(Object.values(result)[0]!.actorRef).toBe("World");
  });

  it("findByService does not match a NAMED_ACTOR entry", () => {
    api.accessControlEntryProvider.add(mkNamedActorAccess("ep-1", "World"));
    expect(
      Object.keys(api.accessControlEntryProvider.findByService("World")),
    ).toHaveLength(0);
  });

  it("isActorAllowed / isServiceAllowed answer independently for SERVICE and NAMED_ACTOR", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1", true));
    api.accessControlEntryProvider.add(
      mkNamedActorAccess("ep-1", "World", false),
    );
    expect(
      api.accessControlEntryProvider.isServiceAllowed("ep-1", "svc-1"),
    ).toBe(true);
    expect(
      api.accessControlEntryProvider.isActorAllowed(
        "ep-1",
        "NAMED_ACTOR",
        "World",
      ),
    ).toBe(false);
  });

  it("keeps a ROLE entry apart from a service or named actor with the same ref", () => {
    api.accessControlEntryProvider.add(mkRoleAccess("ep-1", "admin"));
    api.accessControlEntryProvider.add(
      mkNamedActorAccess("ep-1", "admin", false),
    );
    expect(
      api.accessControlEntryProvider.isActorAllowed("ep-1", "ROLE", "admin"),
    ).toBe(true);
    expect(
      api.accessControlEntryProvider.isActorAllowed(
        "ep-1",
        "NAMED_ACTOR",
        "admin",
      ),
    ).toBe(false);
    expect(
      Object.keys(api.accessControlEntryProvider.findByService("admin")),
    ).toHaveLength(0);
    api.accessControlEntryProvider.deleteServiceEntries("admin");
    expect(
      Object.keys(api.accessControlEntryProvider.findByActor("ROLE", "admin")),
    ).toHaveLength(1);
  });

  it("deleteServiceEntries leaves NAMED_ACTOR entries untouched", () => {
    api.accessControlEntryProvider.add(mkAccess("ep-1", "svc-1"));
    api.accessControlEntryProvider.add(mkNamedActorAccess("ep-1", "World"));
    api.accessControlEntryProvider.deleteServiceEntries("svc-1");
    expect(
      Object.keys(
        api.accessControlEntryProvider.findByActor("NAMED_ACTOR", "World"),
      ),
    ).toHaveLength(1);
  });
});
