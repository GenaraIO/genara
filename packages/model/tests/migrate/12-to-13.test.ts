import { describe, expect, it } from "bun:test";
import {
  ProjectSpecificationSchema,
  connectionIdOf,
  effectiveAccess,
  isSpec12,
  migrateSpec12To13,
  migrateSpec13To14,
  type ElementRef,
  type ProjectSpecification,
} from "@/index.js";

const at = { x: 100, y: 200 };
const ep = (id: string): ElementRef => ({ type: "endpoint", id });
const fn = (id: string): ElementRef => ({ type: "function", id });

// A spec 12 as a stored project holds it: services, endpoints, processes, workflows and the allow list.
const spec12 = (extra: Record<string, unknown> = {}) => ({
  name: "Shop",
  slug: "shop",
  variables: {},
  dataTypes: {},
  derivations: {},
  fields: {},
  services: { "s-user": { name: "user" }, "s-project": { name: "project" }, "s-web": { name: "web" } },
  events: {},
  endpoints: {
    "e-signup": { name: "signup", method: "POST", path: "/signup", serviceId: "s-user" },
    "e-me": { name: "me", method: "GET", path: "/me", serviceId: "s-user" },
    "e-owner": { name: "owner", method: "GET", path: "/owner", serviceId: "s-project" },
    "e-page": { name: "page", method: "GET", path: "/", serviceId: "s-web" },
  },
  processes: { "p-sync": { name: "Sync", description: "", serviceId: "s-project" } },
  databases: { "db-user": { name: "userdb" } },
  workflows: {},
  accessControlAllowList: {},
  variableServiceAssociations: {},
  endpointResponseDataTypeAssociations: {},
  ...extra,
});

const signup = {
  name: "Sign-up",
  description: "",
  elements: {
    visitor: { type: "actor", name: "Visitor", position: at },
    signup: { type: "endpoint", endpointId: "e-signup", position: at },
    me: { type: "endpoint", endpointId: "e-me", position: at },
    db: { type: "database", databaseId: "db-user", position: at },
  },
  connectors: {
    c1: { originId: "visitor", destinationId: "signup" },
    c2: { originId: "signup", destinationId: "db", access: "read" },
    c4: { originId: "signup", destinationId: "me" },
  },
};

const ownerLookup = {
  name: "Owner lookup",
  description: "",
  elements: {
    sync: { type: "process", processId: "p-sync", position: at },
    owner: { type: "endpoint", endpointId: "e-owner", position: at },
    signup: { type: "endpoint", endpointId: "e-signup", position: at },
    db: { type: "database", databaseId: "db-user", position: at },
  },
  connectors: {
    c1: { originId: "sync", destinationId: "signup" },
    c2: { originId: "owner", destinationId: "db", access: "read" },
    c3: { originId: "signup", destinationId: "db", access: "readwrite" },
  },
};

const migrate = (input: unknown) => {
  const { spec, log } = migrateSpec12To13(input);
  return { spec: spec as unknown as ProjectSpecification, log };
};

describe("migrateSpec12To13", () => {
  it("keeps the access of every service: the same resources and calls as the workflows drew them", () => {
    const { spec } = migrate(spec12({ workflows: { w1: signup, w2: ownerLookup } }));
    const access = effectiveAccess(spec);
    expect(access.resources).toEqual([
      { serviceId: "s-project", kind: "database", resourceId: "db-user", level: "read", flowIds: ["w2"] },
      { serviceId: "s-user", kind: "database", resourceId: "db-user", level: "readwrite", flowIds: ["w1", "w2"] },
    ]);
    // The named actor "Visitor" checked nothing before; now it is a role the callee checks.
    expect(access.calls).toEqual([
      { endpointId: "e-signup", actorType: "ROLE", actorRef: "Visitor", actorId: expect.stringMatching(/^ac_/), flowIds: ["w1"] },
      { endpointId: "e-signup", actorType: "SERVICE", actorRef: "s-project", flowIds: ["w2"] },
    ]);
    expect(ProjectSpecificationSchema.safeParse(migrateSpec13To14(spec).spec).success).toBe(true);
  });

  it("turns processes into functions with the same ids, and workflows into flows with the same ids, keys and positions", () => {
    const { spec } = migrate(spec12({ workflows: { w1: signup } }));
    expect(spec.functions).toEqual({ "p-sync": { name: "Sync", description: "", serviceId: "s-project" } });
    expect(Object.keys(spec.flows.w1!.nodes)).toEqual(["visitor", "signup", "me", "db"]);
    expect(Object.keys(spec.flows.w1!.edges)).toEqual(["c1", "c2", "c4"]);
    expect(spec.flows.w1!.nodes.signup).toEqual({ ref: ep("e-signup"), position: at });
    expect(spec.flows.w1!.edges.c2).toEqual({
      connectionId: connectionIdOf(ep("e-signup"), { type: "database", id: "db-user" }),
      fromNode: "signup",
      toNode: "db",
    });
    for (const gone of ["workflows", "processes", "accessControlAllowList"]) expect(gone in spec).toBe(false);
  });

  it("writes a service end out: as origin every endpoint and function, as the target of a call every endpoint", () => {
    const whole = {
      name: "Whole",
      description: "",
      elements: {
        world: { type: "actor", name: "World", position: at },
        project: { type: "service", serviceId: "s-project", position: at },
        user: { type: "service", serviceId: "s-user", position: { x: 500, y: 0 } },
      },
      connectors: { c1: { originId: "world", destinationId: "user" }, c2: { originId: "project", destinationId: "user" } },
    };
    const { spec, log } = migrate(spec12({ workflows: { w: whole } }));
    const pairs = Object.values(spec.connections).map(({ from, to }) => `${from.id}>${to.id}`);
    expect(pairs.sort()).toEqual(
      [
        `${Object.keys(spec.actors!).find((id) => spec.actors![id]!.name === "World")}>e-me`,
        `${Object.keys(spec.actors!).find((id) => spec.actors![id]!.name === "World")}>e-signup`,
        "e-owner>e-me",
        "e-owner>e-signup",
        "p-sync>e-me",
        "p-sync>e-signup",
      ].sort(),
    );
    // The service node is replaced by a column of nodes, one per element it was written out to.
    const flow = spec.flows.w!;
    expect(Object.keys(flow.nodes).sort()).toEqual(["project-1", "project-2", "user-1", "user-2", "world"]);
    expect(flow.nodes["user-1"]).toEqual({ ref: ep("e-me"), position: { x: 500, y: 0 } });
    expect(flow.nodes["user-2"]).toEqual({ ref: ep("e-signup"), position: { x: 500, y: 90 } });
    expect(Object.keys(flow.edges).sort()).toEqual(["c1-1", "c1-2", "c2-1", "c2-2", "c2-3", "c2-4"]);
    expect(log).toContain("Service user written out to its endpoints and functions: 6 connections");
    expect(ProjectSpecificationSchema.safeParse(spec).success).toBe(true);
    // A whole-service call allowed every endpoint: now every endpoint is allowed one by one.
    expect(effectiveAccess(spec).calls.filter((call) => call.actorType === "SERVICE").map((call) => call.endpointId)).toEqual(["e-me", "e-signup"]);
  });

  it("makes workloads of the groups option and takes the option out of the plugin's configuration", () => {
    const { spec, log } = migrate(
      spec12({
        plugins: [
          {
            // As stored: the options inside the configuration, the plugin pinned under a namespace.
            id: "027bd348-7ed2-4d31-8ab2-e85d5cf965a9/nestjs",
            version: "0.13.0",
            enabled: true,
            serviceIds: [],
            configuration: { rules: {}, options: { port: 3000, groups: [{ name: "core", serviceIds: ["s-user", "s-project"] }, { name: "edge", serviceIds: ["s-user", "s-web", "s-gone"] }] } },
          },
          { id: "genara/commander", version: "0.4.0", enabled: true, serviceIds: [], configuration: { groups: [{ name: "core", serviceIds: ["s-web"] }], clients: [] } },
          { id: "genara/sqlite", version: "0.6.0", enabled: true, serviceIds: [], configuration: { options: { groups: [{ name: "db", databaseIds: ["db-user"] }] } } },
        ],
      }),
    );
    expect(Object.values(spec.workloads!).map(({ name, serviceIds }) => ({ name, serviceIds }))).toEqual([
      { name: "core", serviceIds: ["s-user", "s-project"] },
      { name: "edge", serviceIds: ["s-web"] },
    ]);
    expect(log).toContain("Service user is in the groups core and edge: it stays in core");
    expect(log).toContain("Service web is in the groups edge and core: it stays in edge");
    expect(spec.plugins!.map((entry) => entry.configuration)).toEqual([
      { rules: {}, options: { port: 3000 } },
      { clients: [] },
      { options: { groups: [{ name: "db", databaseIds: ["db-user"] }] } },
    ]);
    expect(ProjectSpecificationSchema.safeParse(migrateSpec13To14(spec).spec).success).toBe(true);
  });

  it("makes one actor per name, World public, every other named actor a role, and always World and Signed in", () => {
    const actors = {
      name: "Actors",
      description: "",
      elements: {
        a: { type: "actor", name: "Admin User", position: at },
        b: { type: "actor", name: " admin user ", position: at },
        w: { type: "actor", name: "world", position: at },
        e: { type: "endpoint", endpointId: "e-me", position: at },
      },
      connectors: { c1: { originId: "a", destinationId: "e" }, c2: { originId: "b", destinationId: "e" }, c3: { originId: "w", destinationId: "e" } },
    };
    const { spec, log } = migrate(spec12({ workflows: { w: actors } }));
    expect(Object.values(spec.actors!).map(({ name, identity }) => ({ name, identity }))).toEqual([
      { name: "World", identity: { kind: "public" } },
      { name: "Signed in", identity: { kind: "authenticated" } },
      { name: "Admin User", identity: { kind: "role", role: "Admin-User" } },
    ]);
    expect(Object.keys(spec.connections)).toHaveLength(2);
    expect(log).toContain("Actor Admin User became a role actor: callers need the role Admin-User in their token");
  });

  it("keeps a role entry a role: \"world\" does not open the endpoint to everyone, and a box \"Admin\" checks the role as written", () => {
    const boxes = {
      name: "Admins",
      description: "",
      elements: { a: { type: "actor", name: "Admin", position: at }, e: { type: "endpoint", endpointId: "e-owner", position: at } },
      connectors: { c1: { originId: "a", destinationId: "e" } },
    };
    const { spec } = migrate(
      spec12({
        workflows: { w: boxes },
        accessControlAllowList: {
          r: { endpointId: "e-me", actorType: "ROLE", actorRef: "world", allowed: true },
          s: { endpointId: "e-page", actorType: "ROLE", actorRef: "admin", allowed: true },
        },
      }),
    );
    const actorOf = (endpointId: string) =>
      Object.values(spec.connections)
        .filter((c) => c.to.id === endpointId && c.from.type === "actor")
        .map((c) => spec.actors![c.from.id]!)
        .map(({ name, identity }) => ({ name, identity }));
    expect(actorOf("e-me")).toEqual([{ name: "Role world", identity: { kind: "role", role: "world" } }]);
    expect(actorOf("e-page")).toEqual([{ name: "admin", identity: { kind: "role", role: "admin" } }]);
    // The box Admin is the role admin: a token with "admin" is let in where the box drew it.
    expect(actorOf("e-owner")).toEqual([{ name: "admin", identity: { kind: "role", role: "admin" } }]);
    expect(Object.values(spec.actors!).filter((actor) => actor.identity.kind === "public")).toHaveLength(1);
  });

  it("derives actor and workload ids from the project, so two migrated projects do not share one", () => {
    const groups = { plugins: [{ id: "genara/nestjs", version: "0.13.0", enabled: true, serviceIds: [], configuration: { options: { groups: [{ name: "core", serviceIds: ["s-user"] }] } } }] };
    const one = migrate(spec12({ id: "p-one", ...groups })).spec;
    const two = migrate(spec12({ id: "p-two", ...groups })).spec;
    expect(Object.keys(one.actors!)).not.toEqual(Object.keys(two.actors!));
    expect(Object.keys(one.workloads!)).not.toEqual(Object.keys(two.workloads!));
    expect(migrate(spec12({ id: "p-one", ...groups })).spec.actors).toEqual(one.actors);
  });

  it("keeps stored access no arrow draws, and names the endpoints that were public without a caller", () => {
    const { spec, log } = migrate(
      spec12({
        workflows: { w1: ownerLookup },
        accessControlAllowList: {
          a: { endpointId: "e-signup", actorType: "SERVICE", actorRef: "s-project", allowed: true },
          b: { endpointId: "e-me", actorType: "SERVICE", actorRef: "s-project", allowed: true },
          c: { endpointId: "e-me", actorType: "ROLE", actorRef: "admin", allowed: true },
          d: { endpointId: "e-page", actorType: "AUTHENTICATED", actorRef: "*", allowed: true },
          e: { endpointId: "e-owner", actorType: "AUTHENTICATED", actorRef: "*", allowed: false },
          f: { endpointId: "e-page", actorType: "SERVICE", actorRef: "s-user", allowed: false },
        },
      }),
    );
    const calls = effectiveAccess(spec).calls.map(({ endpointId, actorType, actorRef, flowIds }) => [endpointId, actorType, actorRef, flowIds.length]);
    expect(calls).toEqual([
      ["e-me", "ROLE", "admin", 0],
      ["e-me", "SERVICE", "s-project", 0],
      ["e-page", "AUTHENTICATED", "*", 0],
      ["e-signup", "SERVICE", "s-project", 1],
    ]);
    // The service already reached e-signup through an arrow, so its entry adds nothing; e-me it reaches from every endpoint and function.
    expect(Object.values(spec.connections).filter((c) => c.to.id === "e-me" && c.from.type !== "actor").map((c) => c.from.id).sort()).toEqual(["e-owner", "p-sync"]);
    // e-owner was denied to everyone already, so nothing changes for it.
    expect(log.filter((line) => line.includes("are closed now"))).toEqual([]);
    expect(migrate(spec12({ workflows: { w1: ownerLookup } })).log.filter((line) => line.includes("are closed now"))).toEqual(["3 endpoints without a caller were public and are closed now; a connection from World opens one: GET /, GET /me, GET /owner"]);
    expect(log).toContain("4 connections came from the stored allow list, where no arrow drew them; no flow draws them");
  });

  it("drops an arrow it cannot carry over and says why", () => {
    const broken = {
      name: "Broken",
      description: "",
      elements: {
        v: { type: "actor", name: "Visitor", position: at },
        db: { type: "database", databaseId: "db-user", position: at },
        gone: { type: "process", processId: "p-gone", position: at },
        b: { type: "bucket", bucketId: "x", position: at },
      },
      connectors: {
        c1: { originId: "v", destinationId: "db" },
        c2: { originId: "gone", destinationId: "db" },
        c3: { originId: "nowhere", destinationId: "db" },
        c4: { originId: "b", destinationId: "db" },
      },
    };
    const { spec, log } = migrate(spec12({ workflows: { w: broken } }));
    expect(spec.connections).toEqual({});
    expect(log).toEqual(
      expect.arrayContaining([
        "Workflow Broken, arrow c1 dropped: a actor cannot be connected to a database",
        "Workflow Broken, arrow c2 dropped: its process does not exist",
        "Workflow Broken, arrow c3 dropped: an end is not on the canvas",
        "Workflow Broken, arrow c4 dropped: the element kind bucket is gone",
        "Workflow Broken, element gone dropped: its process does not exist",
      ]),
    );
    expect(Object.keys(spec.flows.w!.nodes).sort()).toEqual(["db", "v"]);
  });

  it("is idempotent and does not depend on the order of the keys", () => {
    const first = migrate(spec12({ workflows: { w1: signup, w2: ownerLookup } }));
    expect(isSpec12(first.spec)).toBe(false);
    expect(migrateSpec12To13(first.spec)).toEqual({ spec: first.spec as unknown as Record<string, unknown>, log: [] });
    const reversed = spec12({ workflows: { w2: ownerLookup, w1: signup } });
    reversed.endpoints = Object.fromEntries(Object.entries(reversed.endpoints).reverse()) as typeof reversed.endpoints;
    const second = migrate(reversed);
    expect(Object.keys(second.spec.connections).sort()).toEqual(Object.keys(first.spec.connections).sort());
    expect(second.spec.actors).toEqual(first.spec.actors);
  });

  it("lets a function and an endpoint reach each other after the migration", () => {
    const calls = {
      name: "Calls",
      description: "",
      elements: { sync: { type: "process", processId: "p-sync", position: at }, owner: { type: "endpoint", endpointId: "e-owner", position: at } },
      connectors: { c1: { originId: "owner", destinationId: "sync" } },
    };
    const { spec } = migrate(spec12({ workflows: { w: calls } }));
    expect(Object.values(spec.connections)).toEqual([
      { id: connectionIdOf(ep("e-owner"), fn("p-sync")), from: ep("e-owner"), to: fn("p-sync") },
    ]);
    expect(effectiveAccess(spec).functionCalls).toEqual([
      { functionId: "p-sync", actorType: "SERVICE", actorRef: "s-project", kind: "in-process", flowIds: ["w"] },
    ]);
  });
});
