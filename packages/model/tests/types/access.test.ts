import { describe, expect, it } from "bun:test";
import {
  ConnectionSchema,
  DatabaseSchema,
  ElementRefSchema,
  ProjectSpecificationSchema,
  connectionIdOf,
  connectionIssues,
  connectionWarnings,
  effectiveAccess,
  type ElementRef,
} from "@/types/index.js";

const ep = (id: string): ElementRef => ({ type: "endpoint", id });
const fn = (id: string): ElementRef => ({ type: "function", id });
const db = (id: string): ElementRef => ({ type: "database", id });
const actor = (id: string): ElementRef => ({ type: "actor", id });
const tool = (id: string, endpointKey?: string): ElementRef => ({
  type: "externalTool",
  id,
  ...(endpointKey ? { endpointKey } : {}),
});

type Link = [ElementRef, ElementRef, ("read" | "readwrite")?];
const connections = (...links: Link[]) =>
  Object.fromEntries(
    links.map(([from, to, access]) => {
      const id = connectionIdOf(from, to);
      return [id, { id, from, to, ...(access ? { access } : {}) }];
    }),
  );
const flow = (name: string, ...links: Link[]) => {
  const nodes: Record<string, { ref: ElementRef; position: { x: number; y: number } }> = {};
  const edges: Record<string, { connectionId: string; fromNode: string; toNode: string }> = {};
  links.forEach(([from, to], index) => {
    const fromNode = `${from.type}-${from.id}`;
    const toNode = `${to.type}-${to.id}`;
    nodes[fromNode] = { ref: from, position: { x: 0, y: 0 } };
    nodes[toNode] = { ref: to, position: { x: 0, y: 0 } };
    edges[`e${index}`] = { connectionId: connectionIdOf(from, to), fromNode, toNode };
  });
  return { name, nodes, edges };
};

const base = {
  services: { "s-user": {}, "s-project": {}, "s-web": {} },
  endpoints: {
    "e-signup": { serviceId: "s-user" },
    "e-owner": { serviceId: "s-project" },
    "e-me": { serviceId: "s-user" },
    "e-web": { serviceId: "s-web" },
  },
  functions: {
    "f-sync": { serviceId: "s-project" },
    "f-render": { serviceId: "s-web" },
    "f-mail": { serviceId: "s-user" },
  },
  events: { "ev-signed": {} },
  databases: { "db-user": { name: "userdb" } },
  externalTools: { "t-git": { name: "gitlab" }, "t-ci": { name: "runner" } },
  actors: {
    world: { name: "World", identity: { kind: "public" as const } },
    signed: { name: "Signed in", identity: { kind: "authenticated" as const } },
    admin: { name: "Admin", identity: { kind: "role" as const, role: "admin" } },
  },
};

describe("effectiveAccess", () => {
  it("gives a service the highest level its endpoints and functions get, with the flows that draw them", () => {
    const links: Link[] = [
      [ep("e-signup"), db("db-user"), "read"],
      [ep("e-me"), db("db-user")],
      [ep("e-owner"), db("db-user"), "read"],
    ];
    const { resources } = effectiveAccess({
      ...base,
      connections: connections(...links),
      flows: { w1: flow("Sign-up", links[0]!, links[1]!), w2: flow("Owner", links[2]!, links[0]!) },
    });
    expect(resources).toEqual([
      { serviceId: "s-project", kind: "database", resourceId: "db-user", level: "read", flowIds: ["w2"] },
      { serviceId: "s-user", kind: "database", resourceId: "db-user", level: "readwrite", flowIds: ["w1", "w2"] },
    ]);
  });

  it("allows a call from another service or an actor by its identity, never a call inside one service", () => {
    const { calls } = effectiveAccess({
      ...base,
      connections: connections(
        [actor("world"), ep("e-signup")],
        [actor("signed"), ep("e-me")],
        [actor("admin"), ep("e-me")],
        [fn("f-sync"), ep("e-signup")],
        [ep("e-owner"), ep("e-signup")],
        [ep("e-signup"), ep("e-me")],
      ),
    });
    expect(calls).toEqual([
      { endpointId: "e-me", actorType: "AUTHENTICATED", actorRef: "*", actorId: "signed", flowIds: [] },
      { endpointId: "e-me", actorType: "ROLE", actorRef: "admin", actorId: "admin", flowIds: [] },
      { endpointId: "e-signup", actorType: "PUBLIC", actorRef: "*", actorId: "world", flowIds: [] },
      { endpointId: "e-signup", actorType: "SERVICE", actorRef: "s-project", flowIds: [] },
    ]);
  });

  it("calls a function in process within a workload and over RPC across workloads", () => {
    const spec = {
      ...base,
      workloads: { app: { name: "app", serviceIds: ["s-user", "s-project"] } },
      connections: connections(
        [ep("e-signup"), fn("f-sync")],
        [fn("f-sync"), fn("f-render")],
        [actor("admin"), fn("f-mail")],
        [ep("e-me"), fn("f-mail")],
      ),
    };
    expect(effectiveAccess(spec).functionCalls).toEqual([
      { functionId: "f-mail", actorType: "ROLE", actorRef: "admin", actorId: "admin", kind: "rpc", flowIds: [] },
      { functionId: "f-mail", actorType: "SERVICE", actorRef: "s-user", kind: "in-process", flowIds: [] },
      { functionId: "f-render", actorType: "SERVICE", actorRef: "s-project", kind: "rpc", flowIds: [] },
      { functionId: "f-sync", actorType: "SERVICE", actorRef: "s-user", kind: "in-process", flowIds: [] },
    ]);
    // Moving a service into another workload turns the call into an RPC, without touching a connection.
    expect(
      effectiveAccess({ ...spec, workloads: {} }).functionCalls.find((call) => call.functionId === "f-sync")!.kind,
    ).toBe("rpc");
  });

  it("lets an actor, a service and another tool reach a tool, as a whole or on a declared endpoint", () => {
    const access = effectiveAccess({
      ...base,
      connections: connections(
        [actor("world"), tool("t-git", "api")],
        [fn("f-sync"), tool("t-git")],
        [tool("t-ci"), tool("t-git")],
        [tool("t-git"), tool("t-git")],
      ),
    });
    expect(access.toolTargets).toEqual([
      { toolId: "t-git", actorType: "SERVICE", actorRef: "s-project", flowIds: [] },
      { toolId: "t-git", actorType: "TOOL", actorRef: "t-ci", flowIds: [] },
      { toolId: "t-git", endpointKey: "api", actorType: "PUBLIC", actorRef: "*", actorId: "world", flowIds: [] },
    ]);
  });

  it("lets a tool call an endpoint or a function, and ignores a call to nothing", () => {
    const access = effectiveAccess({
      ...base,
      connections: connections(
        [tool("t-git"), ep("e-signup")],
        [tool("t-git"), fn("f-render")],
        [tool("t-git"), ep("e-gone")],
      ),
    });
    expect(access.toolCalls).toEqual([
      { toolId: "t-git", endpointId: "e-signup", flowIds: [] },
      { toolId: "t-git", functionId: "f-render", flowIds: [] },
    ]);
    expect(access.calls).toEqual([]);
  });

  it("ignores a connection whose end is gone or acts for no service", () => {
    expect(
      effectiveAccess({
        ...base,
        connections: connections([actor("world"), db("db-user")], [ep("e-gone"), db("db-user")], [actor("gone"), ep("e-me")]),
      }),
    ).toEqual({ resources: [], calls: [], functionCalls: [], toolTargets: [], toolCalls: [] });
  });
});

describe("connectionIssues", () => {
  it("reports a missing end, a pair that cannot be connected, an access level on a call and an id not derived", () => {
    const good = connections([ep("e-signup"), ep("e-owner")]);
    const issues = connectionIssues({
      ...base,
      connections: {
        ...connections([ep("e-signup"), db("db-none")], [db("db-user"), ep("e-me")]),
        [connectionIdOf(ep("e-me"), ep("e-owner"))]: { from: ep("e-me"), to: ep("e-owner"), access: "read" },
        "cn_made-up": Object.values(good)[0]!,
      },
    });
    expect(issues.map(([path, message]) => [path.join("."), message])).toEqual([
      [`connections.${connectionIdOf(ep("e-signup"), db("db-none"))}.to`, "Connection names an element that does not exist"],
      [`connections.${connectionIdOf(db("db-user"), ep("e-me"))}`, "These two kinds cannot be connected in this direction"],
      [`connections.${connectionIdOf(ep("e-me"), ep("e-owner"))}.access`, "Only a connection into a database carries an access level"],
      ["connections.cn_made-up", "A connection's id is derived from its two ends (connectionIdOf)"],
    ]);
  });

  it("reports an edge without its connection or its nodes, and nodes that do not show the connection's ends", () => {
    const link: Link = [ep("e-signup"), ep("e-owner")];
    const drawn = flow("F", link);
    const issues = connectionIssues({
      ...base,
      connections: connections(link),
      flows: {
        f: {
          ...drawn,
          nodes: { ...drawn.nodes, ghost: { ref: ep("e-gone"), position: { x: 0, y: 0 } } },
          edges: {
            ...drawn.edges,
            reversed: { connectionId: connectionIdOf(...(link as [ElementRef, ElementRef])), fromNode: "endpoint-e-owner", toNode: "endpoint-e-signup" },
            lost: { connectionId: "cn_none", fromNode: "nowhere", toNode: "endpoint-e-owner" },
          },
        },
      },
    });
    expect(issues.map(([path, message]) => [path.join("."), message])).toEqual([
      ["flows.f.nodes.ghost.ref", "Node shows an element that does not exist"],
      ["flows.f.edges.reversed", "The nodes of an edge show the connection's two ends, in its direction"],
      ["flows.f.edges.lost.connectionId", "Edge names a connection that does not exist"],
      ["flows.f.edges.lost.fromNode", "Edge names a node that is not on its flow"],
    ]);
  });

  it("is enforced by the specification schema", () => {
    const result = ProjectSpecificationSchema.safeParse({
      name: "P",
      slug: "p",
      variables: {},
      dataTypes: {},
      derivations: {},
      fields: {},
      services: {},
      events: {},
      endpoints: {},
      functions: {},
      connections: connections([ep("e-none"), db("db-none")]),
      flows: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
    });
    expect(result.success).toBe(false);
  });
});

describe("connectionWarnings", () => {
  it("names a connection no flow draws and a function called over RPC without types", () => {
    const drawn: Link = [ep("e-signup"), ep("e-owner")];
    const warnings = connectionWarnings({
      ...base,
      functions: { ...base.functions, "f-typed": { serviceId: "s-web", inputDataTypeId: "dt" } },
      connections: connections(drawn, [ep("e-signup"), fn("f-render")], [ep("e-signup"), fn("f-typed")], [ep("e-signup"), fn("f-mail")]),
      flows: { f: flow("F", drawn) },
    });
    expect(warnings.map((warning) => warning.path.join("."))).toEqual([
      ...[
        connectionIdOf(ep("e-signup"), fn("f-mail")),
        connectionIdOf(ep("e-signup"), fn("f-render")),
        connectionIdOf(ep("e-signup"), fn("f-typed")),
      ]
        .sort()
        .map((id) => `connections.${id}`),
      "functions.f-render",
    ]);
  });
});

describe("connectionIdOf", () => {
  it("is stable, depends on the direction and on a tool's endpoint key", () => {
    const id = connectionIdOf(ep("a"), fn("b"));
    expect(id).toMatch(/^cn_[a-z2-7]{20}$/);
    expect(connectionIdOf(ep("a"), fn("b"))).toBe(id);
    expect(connectionIdOf(fn("b"), ep("a"))).not.toBe(id);
    expect(connectionIdOf(tool("t", "api"), ep("a"))).not.toBe(connectionIdOf(tool("t"), ep("a")));
  });
});

describe("schemas", () => {
  it("accept database names that work as folder and Kubernetes object, and refuse others", () => {
    expect(DatabaseSchema.safeParse({ name: "user-db" }).success).toBe(true);
    expect(DatabaseSchema.safeParse({ name: "User_DB" }).success).toBe(false);
    expect(DatabaseSchema.safeParse({ name: "db-" }).success).toBe(false);
  });

  it("parse a ref, with an endpoint key only on a tool, and an access level", () => {
    expect(ElementRefSchema.safeParse(tool("t-git", "api")).success).toBe(true);
    expect(ElementRefSchema.safeParse(tool("t-git", "no/slash")).success).toBe(false);
    expect(ElementRefSchema.safeParse({ type: "endpoint", id: "e", endpointKey: "api" }).success).toBe(false);
    expect(ElementRefSchema.safeParse({ type: "service", id: "s" }).success).toBe(false);
    expect(ConnectionSchema.safeParse({ from: ep("a"), to: db("b"), access: "write" }).success).toBe(false);
  });
});
