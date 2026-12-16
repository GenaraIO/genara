import { describe, expect, it } from "bun:test";
import {
  DatabaseSchema,
  ProjectSpecificationSchema,
  WorkflowConnectorSchema,
  WorkflowElementSchema,
  effectiveAccess,
  workflowIssues,
  type ProjectSpecification,
} from "@/types/index.js";

const at = { x: 0, y: 0 };
const spec = (workflows: ProjectSpecification["workflows"]) => ({
  workflows,
  endpoints: {
    "e-signup": { serviceId: "s-user" },
    "e-owner": { serviceId: "s-project" },
    "e-me": { serviceId: "s-user" },
  },
  processes: { "p-sync": { serviceId: "s-project" } },
  databases: { "db-user": { name: "userdb" } },
});

const signup = {
  name: "Sign-up",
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
} as unknown as ProjectSpecification["workflows"][string];

const ownerLookup = {
  name: "Owner lookup",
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
} as unknown as ProjectSpecification["workflows"][string];

describe("effectiveAccess", () => {
  it("takes the highest level a service gets over all workflows and names where it is drawn", () => {
    const { resources } = effectiveAccess(
      spec({ w1: signup, w2: ownerLookup }),
    );
    expect(resources).toEqual([
      {
        serviceId: "s-project",
        kind: "database",
        resourceId: "db-user",
        level: "read",
        workflowIds: ["w2"],
      },
      {
        serviceId: "s-user",
        kind: "database",
        resourceId: "db-user",
        level: "readwrite",
        workflowIds: ["w1", "w2"],
      },
    ]);
  });

  it("allows a call from another service or an actor, never a call inside one service", () => {
    const { calls } = effectiveAccess(spec({ w1: signup, w2: ownerLookup }));
    expect(calls).toEqual([
      {
        endpointId: "e-signup",
        actorType: "NAMED_ACTOR",
        actorRef: "Visitor",
        workflowIds: ["w1"],
      },
      {
        endpointId: "e-signup",
        actorType: "SERVICE",
        actorRef: "s-project",
        workflowIds: ["w2"],
      },
    ]);
  });

  it("lists a workflow once even when it draws the same call twice", () => {
    const twice = {
      name: "Twice",
      elements: {
        visitor: { type: "actor", name: "Visitor", position: at },
        a: { type: "endpoint", endpointId: "e-signup", position: at },
      },
      connectors: {
        c1: { originId: "visitor", destinationId: "a" },
        c2: { originId: "visitor", destinationId: "a" },
      },
    } as unknown as ProjectSpecification["workflows"][string];
    expect(effectiveAccess(spec({ w1: twice })).calls).toEqual([
      {
        endpointId: "e-signup",
        actorType: "NAMED_ACTOR",
        actorRef: "Visitor",
        workflowIds: ["w1"],
      },
    ]);
  });

  it("ignores an arrow whose element is gone or whose origin acts for no service", () => {
    const broken = {
      name: "Broken",
      elements: {
        db: { type: "database", databaseId: "db-user", position: at },
        visitor: { type: "actor", name: "V", position: at },
      },
      connectors: {
        c1: { originId: "visitor", destinationId: "db" },
        c2: { originId: "gone", destinationId: "db" },
      },
    } as unknown as ProjectSpecification["workflows"][string];
    expect(effectiveAccess(spec({ w: broken }))).toEqual({
      resources: [],
      calls: [],
      wholeCalls: [],
      toolTargets: [],
      toolCalls: [],
    });
  });
});

describe("workflowIssues", () => {
  it("reports a missing database and an access level on a call", () => {
    const bad = {
      name: "Bad",
      elements: {
        a: { type: "endpoint", endpointId: "e-signup", position: at },
        b: { type: "endpoint", endpointId: "e-owner", position: at },
        db: { type: "database", databaseId: "db-none", position: at },
      },
      connectors: { c1: { originId: "a", destinationId: "b", access: "read" } },
    } as unknown as ProjectSpecification["workflows"][string];
    expect(workflowIssues(spec({ w: bad }))).toEqual([
      [["w", "elements", "db"], "Element names a database that does not exist"],
      [
        ["w", "connectors", "c1", "access"],
        "Only an arrow into a database carries an access level",
      ],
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
      workflows: {
        w: {
          name: "W",
          elements: {
            db: { type: "database", databaseId: "db-none", position: at },
          },
          connectors: {},
        },
      },
      processes: {},
      accessControlAllowList: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
    });
    expect(result.success).toBe(false);
  });
});

describe("resource schemas", () => {
  it("accept names that work as folder, Kubernetes object, and refuse others", () => {
    expect(DatabaseSchema.safeParse({ name: "user-db" }).success).toBe(true);
    expect(DatabaseSchema.safeParse({ name: "User_DB" }).success).toBe(false);
    expect(DatabaseSchema.safeParse({ name: "db-" }).success).toBe(false);
  });

  it("parse the new workflow elements and the access level on a connector", () => {
    expect(
      WorkflowElementSchema.safeParse({
        type: "database",
        databaseId: "db-1",
        position: at,
      }).success,
    ).toBe(true);
    expect(
      WorkflowElementSchema.safeParse({
        type: "bucket",
        bucketId: "b-1",
        position: at,
      }).success,
    ).toBe(false);
    expect(
      WorkflowConnectorSchema.safeParse({
        originId: "a",
        destinationId: "b",
        access: "write",
      }).success,
    ).toBe(false);
  });
});

describe("a whole service as the target of an arrow", () => {
  const whole = (
    workflow: Partial<{
      elements: Record<string, unknown>;
      connectors: Record<string, unknown>;
    }>,
  ) =>
    ({
      name: "Public",
      elements: {},
      connectors: {},
      ...workflow,
    }) as unknown as ProjectSpecification["workflows"][string];

  it("parses the service element", () => {
    const parsed = WorkflowElementSchema.safeParse({
      type: "service",
      serviceId: "s-web",
      position: at,
    });
    expect(parsed.success).toBe(true);
    expect(
      WorkflowElementSchema.safeParse({ type: "service", position: at })
        .success,
    ).toBe(false);
  });

  it("lets an actor and another service reach the whole service, and counts each pair once", () => {
    const workflow = whole({
      elements: {
        visitor: { type: "actor", name: "World", position: at },
        sync: { type: "process", processId: "p-sync", position: at },
        web: { type: "service", serviceId: "s-web", position: at },
        own: { type: "process", processId: "p-web", position: at },
      },
      connectors: {
        c1: { originId: "visitor", destinationId: "web" },
        c2: { originId: "sync", destinationId: "web" },
        c3: { originId: "own", destinationId: "web" },
      },
    });
    const access = effectiveAccess({
      ...spec({ "wf-1": workflow, "wf-2": workflow }),
      processes: {
        "p-sync": { serviceId: "s-project" },
        "p-web": { serviceId: "s-web" },
      },
    });

    expect(access.wholeCalls).toEqual([
      {
        serviceId: "s-web",
        actorType: "NAMED_ACTOR",
        actorRef: "World",
        workflowIds: ["wf-1", "wf-2"],
      },
      {
        serviceId: "s-web",
        actorType: "SERVICE",
        actorRef: "s-project",
        workflowIds: ["wf-1", "wf-2"],
      },
    ]);
    expect(access.calls).toEqual([]);
  });

  it("lets a service element reach a database, an endpoint and another whole service, never itself", () => {
    const workflow = whole({
      elements: {
        user: { type: "service", serviceId: "s-user", position: at },
        project: { type: "service", serviceId: "s-project", position: at },
        owner: { type: "endpoint", endpointId: "e-owner", position: at },
        me: { type: "endpoint", endpointId: "e-me", position: at },
        db: { type: "database", databaseId: "db-user", position: at },
      },
      connectors: {
        c1: { originId: "user", destinationId: "db" },
        c2: { originId: "user", destinationId: "owner" },
        c3: { originId: "user", destinationId: "project" },
        c4: { originId: "user", destinationId: "me" },
      },
    });
    const access = effectiveAccess(spec({ "wf-1": workflow }));

    expect(access.resources).toEqual([
      {
        serviceId: "s-user",
        kind: "database",
        resourceId: "db-user",
        level: "readwrite",
        workflowIds: ["wf-1"],
      },
    ]);
    expect(access.calls).toEqual([
      {
        endpointId: "e-owner",
        actorType: "SERVICE",
        actorRef: "s-user",
        workflowIds: ["wf-1"],
      },
    ]);
    expect(access.wholeCalls).toEqual([
      {
        serviceId: "s-project",
        actorType: "SERVICE",
        actorRef: "s-user",
        workflowIds: ["wf-1"],
      },
    ]);
  });

  it("ignores a service element with no service behind it", () => {
    const workflow = whole({
      elements: {
        visitor: { type: "actor", name: "World", position: at },
        web: { type: "service", serviceId: "", position: at },
      },
      connectors: { c1: { originId: "visitor", destinationId: "web" } },
    });

    expect(effectiveAccess(spec({ "wf-1": workflow })).wholeCalls).toEqual([]);
  });
});

describe("an external tool as the source and the target of arrows", () => {
  const tools = { "t-git": { name: "gitlab" }, "t-ci": { name: "runner" } };
  const withTools = (workflow: unknown) =>
    ({
      ...spec({
        "wf-1": workflow as ProjectSpecification["workflows"][string],
      }),
      externalTools: tools,
      processes: { "p-sync": { serviceId: "s-project" } },
    }) as unknown as Parameters<typeof effectiveAccess>[0];

  it("parses the element, with and without an endpoint key", () => {
    expect(
      WorkflowElementSchema.safeParse({
        type: "externalTool",
        toolId: "t-git",
        position: at,
      }).success,
    ).toBe(true);
    expect(
      WorkflowElementSchema.safeParse({
        type: "externalTool",
        toolId: "t-git",
        endpointKey: "api",
        position: at,
      }).success,
    ).toBe(true);
    expect(
      WorkflowElementSchema.safeParse({
        type: "externalTool",
        toolId: "t-git",
        endpointKey: "no/slash",
        position: at,
      }).success,
    ).toBe(false);
    expect(
      WorkflowElementSchema.safeParse({ type: "externalTool", position: at })
        .success,
    ).toBe(false);
  });

  it("lets an actor, a service and another tool reach a tool, as a whole or on a declared endpoint", () => {
    const access = effectiveAccess(
      withTools({
        name: "Git",
        elements: {
          world: { type: "actor", name: "World", position: at },
          sync: { type: "process", processId: "p-sync", position: at },
          ci: { type: "externalTool", toolId: "t-ci", position: at },
          git: { type: "externalTool", toolId: "t-git", position: at },
          gitApi: {
            type: "externalTool",
            toolId: "t-git",
            endpointKey: "api",
            position: at,
          },
          self: { type: "externalTool", toolId: "t-git", position: at },
        },
        connectors: {
          c1: { originId: "world", destinationId: "gitApi" },
          c2: { originId: "sync", destinationId: "git" },
          c3: { originId: "ci", destinationId: "git" },
          c4: { originId: "self", destinationId: "git" },
          c5: { originId: "world", destinationId: "gitApi" },
        },
      }),
    );

    expect(access.toolTargets).toEqual([
      {
        toolId: "t-git",
        actorType: "SERVICE",
        actorRef: "s-project",
        workflowIds: ["wf-1"],
      },
      {
        toolId: "t-git",
        actorType: "TOOL",
        actorRef: "t-ci",
        workflowIds: ["wf-1"],
      },
      {
        toolId: "t-git",
        endpointKey: "api",
        actorType: "NAMED_ACTOR",
        actorRef: "World",
        workflowIds: ["wf-1"],
      },
    ]);
  });

  it("lets a tool call a service endpoint or a whole service, and ignores a call to nothing", () => {
    const access = effectiveAccess(
      withTools({
        name: "Hooks",
        elements: {
          git: { type: "externalTool", toolId: "t-git", position: at },
          hook: { type: "endpoint", endpointId: "e-signup", position: at },
          ghost: { type: "endpoint", endpointId: "e-gone", position: at },
          web: { type: "service", serviceId: "s-web", position: at },
          empty: { type: "externalTool", toolId: "", position: at },
        },
        connectors: {
          c1: { originId: "git", destinationId: "hook" },
          c2: { originId: "git", destinationId: "web" },
          c3: { originId: "git", destinationId: "ghost" },
          c4: { originId: "empty", destinationId: "hook" },
        },
      }),
    );

    expect(access.toolCalls).toEqual([
      { toolId: "t-git", serviceId: "s-web", workflowIds: ["wf-1"] },
      { toolId: "t-git", endpointId: "e-signup", workflowIds: ["wf-1"] },
    ]);
    expect(access.calls).toEqual([]);
    expect(access.wholeCalls).toEqual([]);
  });

  it("reports a tool element whose tool is gone, and an access level on an arrow into a tool", () => {
    const workflow = {
      name: "Bad",
      elements: {
        world: { type: "actor", name: "World", position: at },
        ghost: { type: "externalTool", toolId: "t-gone", position: at },
        git: { type: "externalTool", toolId: "t-git", position: at },
      },
      connectors: {
        c1: { originId: "world", destinationId: "git", access: "read" },
      },
    };
    const issues = workflowIssues(withTools(workflow) as never);

    expect(issues.map(([path, message]) => [path.join("."), message])).toEqual([
      [
        "wf-1.elements.ghost",
        "Element names an external tool that does not exist",
      ],
      [
        "wf-1.connectors.c1.access",
        "Only an arrow into a database carries an access level",
      ],
    ]);
  });
});
