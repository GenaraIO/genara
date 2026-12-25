import { describe, it, expect } from "bun:test";
import {
  ActorSchema,
  DataTypeSchema,
  DerivationSchema,
  EndpointSchema,
  EventSchema,
  FieldConstraintsSchema,
  FieldSchema,
  PluginReferenceSchema,
  FlowSchema,
  FunctionSchema,
  CronJobSchema,
  functionIssues,
  ServiceSchema,
  VariableSchema,
  WorkloadSchema,
  workloadIssues,
  workloadOf,
  VariableServiceAssociationValue,
  EndpointResponseAssociation,
  ProjectSpecificationSchema,
  type ProjectSpecification,
  Method,
} from "@/types/index.js";

const pos = { x: 10, y: 20 };

describe("DataTypeSchema", () => {
  it("parses a complex type", () => {
    const result = DataTypeSchema.parse({
      name: "UserDTO",
      isPredefined: false,
    });
    expect(result.name).toBe("UserDTO");
    expect(result.isPredefined).toBe(false);
  });

  it("defaults isPredefined to false", () => {
    const result = DataTypeSchema.parse({ name: "UserDTO" });
    expect(result.isPredefined).toBe(false);
  });

  it("rejects empty name", () => {
    expect(() =>
      DataTypeSchema.parse({ name: "", isPredefined: false }),
    ).toThrow();
  });

  it("rejects name exceeding 100 characters", () => {
    expect(() => DataTypeSchema.parse({ name: "a".repeat(101) })).toThrow();
  });

  // Shape only, no `z.enum`: which declaration styles exist is decided by the
  // generator at runtime from templates and plugins.
  it("leaves declarationStyle absent when it is not given (F-LIB-03)", () => {
    const result = DataTypeSchema.parse({ name: "UserDTO" });
    expect(result.declarationStyle).toBeUndefined();
  });

  it("keeps a declarationStyle it was given (F-LIB-03)", () => {
    const result = DataTypeSchema.parse({
      name: "UserDTO",
      declarationStyle: "class-validator",
    });
    expect(result.declarationStyle).toBe("class-validator");
  });

  it("rejects an empty declarationStyle (project-specification-ts#13)", () => {
    expect(() =>
      DataTypeSchema.parse({ name: "UserDTO", declarationStyle: "" }),
    ).toThrow();
  });

  it("rejects a declarationStyle exceeding 64 characters (project-specification-ts#13)", () => {
    expect(() =>
      DataTypeSchema.parse({
        name: "UserDTO",
        declarationStyle: "a".repeat(65),
      }),
    ).toThrow();
  });

  it("rejects a declarationStyle with invalid characters (project-specification-ts#13)", () => {
    expect(() =>
      DataTypeSchema.parse({ name: "UserDTO", declarationStyle: "Not Valid!" }),
    ).toThrow();
  });

  // An unknown but well-formed style passes on purpose; only the shape is checked.
  it("accepts a well-formed but unknown declarationStyle (project-specification-ts#13)", () => {
    expect(
      DataTypeSchema.parse({
        name: "UserDTO",
        declarationStyle: "kein-existierender-stil",
      }).declarationStyle,
    ).toBe("kein-existierender-stil");
  });

  it("keeps the plugin a declaration style comes from", () => {
    const result = DataTypeSchema.parse({
      name: "UserDTO",
      declarationStyle: "zod",
      declarationStylePlugin: "genara/zod",
    });
    expect(result.declarationStylePlugin).toBe("genara/zod");
  });

  it("leaves declarationStylePlugin absent for a built-in style", () => {
    expect(
      DataTypeSchema.parse({ name: "UserDTO", declarationStyle: "interface" })
        .declarationStylePlugin,
    ).toBeUndefined();
  });

  it("rejects a declarationStylePlugin that is not reverse-DNS", () => {
    expect(() =>
      DataTypeSchema.parse({
        name: "UserDTO",
        declarationStyle: "zod",
        declarationStylePlugin: "zod",
      }),
    ).toThrow();
  });

  it("rejects a non-string declarationStyle (F-LIB-03)", () => {
    expect(() =>
      DataTypeSchema.parse({ name: "UserDTO", declarationStyle: 42 }),
    ).toThrow();
  });
});

describe("EndpointSchema", () => {
  it("parses a valid endpoint", () => {
    const data = {
      name: "getUser",
      method: "GET",
      path: "/users/:id",
      serviceId: "svc-1",
    };
    expect(EndpointSchema.parse(data).name).toBe("getUser");
  });

  it("rejects invalid HTTP method", () => {
    expect(() =>
      EndpointSchema.parse({
        name: "x",
        method: "INVALID",
        path: "/x",
        serviceId: "s",
      }),
    ).toThrow();
  });

  it("accepts all valid HTTP methods", () => {
    for (const method of Object.values(Method)) {
      expect(
        EndpointSchema.parse({ name: "x", method, path: "/x", serviceId: "s" })
          .method,
      ).toBe(method);
    }
  });

  it("rejects empty name", () => {
    expect(() =>
      EndpointSchema.parse({
        name: "",
        method: "GET",
        path: "/x",
        serviceId: "s",
      }),
    ).toThrow();
  });
});

describe("EventSchema", () => {
  it("parses a valid event", () => {
    const data = {
      name: "UserCreated",
      description: "fired on signup",
      payloadDataTypeId: "dt-1",
    };
    expect(EventSchema.parse(data)).toEqual(data);
  });

  it("rejects missing payloadDataTypeId", () => {
    expect(() =>
      EventSchema.parse({ name: "UserCreated", description: "" }),
    ).toThrow();
  });
});

describe("FieldSchema", () => {
  it("parses a valid field", () => {
    const data = {
      name: "email",
      parentDataTypeId: "dt-1",
      isRequired: true,
      dataTypeId: "dt-string",
    };
    expect(FieldSchema.parse(data).name).toBe("email");
  });

  it("rejects empty name", () => {
    expect(() =>
      FieldSchema.parse({
        name: "",
        parentDataTypeId: "dt-1",
        isRequired: true,
        dataTypeId: "dt-s",
      }),
    ).toThrow();
  });

  it("rejects missing isRequired", () => {
    expect(() =>
      FieldSchema.parse({
        name: "x",
        parentDataTypeId: "dt-1",
        dataTypeId: "dt-s",
      }),
    ).toThrow();
  });
});

describe("FieldSchema isNullable", () => {
  const field = {
    name: "note",
    parentDataTypeId: "dt-1",
    isRequired: true,
    dataTypeId: "STRING",
  };

  it("keeps isNullable apart from isRequired and leaves it out of an old field", () => {
    expect(FieldSchema.parse({ ...field, isNullable: true })).toMatchObject({
      isRequired: true,
      isNullable: true,
    });
    expect(
      FieldSchema.parse({ ...field, isRequired: false, isNullable: false }),
    ).toMatchObject({ isRequired: false, isNullable: false });
    expect("isNullable" in FieldSchema.parse(field)).toBe(false);
  });

  it("refuses a non-boolean isNullable", () => {
    expect(() => FieldSchema.parse({ ...field, isNullable: "yes" })).toThrow();
  });
});

describe("FieldConstraintsSchema", () => {
  const field = {
    name: "code",
    parentDataTypeId: "dt-1",
    isRequired: true,
    dataTypeId: "STRING",
  };

  it("keeps the constraints on a field", () => {
    const constraints = {
      minLength: 5,
      maxLength: 10,
      pattern: "^[a-z]+$",
      format: "email" as const,
    };
    expect(FieldSchema.parse({ ...field, constraints }).constraints).toEqual(
      constraints,
    );
    expect(FieldSchema.parse(field).constraints).toBeUndefined();
  });

  it("accepts every keyword at once", () => {
    const all = {
      minimum: -1.5,
      maximum: 2,
      exclusiveMinimum: -2,
      exclusiveMaximum: 3,
      multipleOf: 0.5,
      minItems: 0,
      maxItems: 4,
      uniqueItems: true,
    };
    expect(FieldConstraintsSchema.parse(all)).toEqual(all);
  });

  it("rejects a minimum above its maximum, per pair", () => {
    for (const [low, high] of [
      ["minLength", "maxLength"],
      ["minimum", "maximum"],
      ["minItems", "maxItems"],
    ]) {
      const result = FieldConstraintsSchema.safeParse({
        [low as string]: 5,
        [high as string]: 4,
      });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toBe(
        `${low} must not exceed ${high}`,
      );
    }
  });

  it("rejects a pattern that cannot become a literal", () => {
    for (const pattern of ["", "a\nb", "(", "x".repeat(501)]) {
      expect(FieldConstraintsSchema.safeParse({ pattern }).success).toBe(false);
    }
  });

  it("accepts the network and date formats and the three text checks", () => {
    for (const format of [
      "date-time",
      "date",
      "time",
      "ipv4",
      "ipv6",
      "hostname",
    ]) {
      expect(FieldConstraintsSchema.safeParse({ format }).success).toBe(true);
    }
    const text = { startsWith: "ord_", endsWith: ".pdf", includes: "@" };
    expect(FieldConstraintsSchema.parse(text)).toEqual(text);
  });

  it("rejects a text check that cannot become a one-line literal", () => {
    for (const startsWith of ["", "a\nb", "a\u2028b", "x".repeat(201)]) {
      expect(FieldConstraintsSchema.safeParse({ startsWith }).success).toBe(
        false,
      );
    }
  });

  it("rejects negative or fractional counts, unknown formats and a non-positive step", () => {
    expect(FieldConstraintsSchema.safeParse({ minLength: -1 }).success).toBe(
      false,
    );
    expect(FieldConstraintsSchema.safeParse({ maxItems: 1.5 }).success).toBe(
      false,
    );
    expect(FieldConstraintsSchema.safeParse({ format: "ip" }).success).toBe(
      false,
    );
    expect(FieldConstraintsSchema.safeParse({ multipleOf: 0 }).success).toBe(
      false,
    );
    expect(
      FieldConstraintsSchema.safeParse({ minimum: Number.POSITIVE_INFINITY })
        .success,
    ).toBe(false);
  });
});

describe("ServiceSchema", () => {
  it("parses a valid service", () => {
    const data = { name: "UserService", description: "" };
    expect(ServiceSchema.parse(data).name).toBe("UserService");
  });

  // Was the one place a service declared a technology; plugins carry that now, per project.
  it("ignores a technology someone still sends", () => {
    const parsed = ServiceSchema.parse({
      name: "UserService",
      description: "",
      serviceTechnology: { name: "Node.js" },
    });
    expect("serviceTechnology" in parsed).toBe(false);
  });
});

describe("VariableSchema", () => {
  it("parses a valid variable", () => {
    expect(
      VariableSchema.parse({
        name: "DB_URL",
        description: "",
        value: "postgres://localhost:5432/app",
        kind: "plaintext",
      }),
    ).toEqual({
      name: "DB_URL",
      description: "",
      value: "postgres://localhost:5432/app",
      kind: "plaintext",
    });
  });

  // Why defaults and not `.optional()`: an old spec still parses, and a template
  // never receives `undefined`.
  it("fills value and kind when they are missing", () => {
    expect(VariableSchema.parse({ name: "DB_URL" })).toEqual({
      name: "DB_URL",
      value: "",
      kind: "plaintext",
    });
  });

  it("rejects an unknown kind", () => {
    expect(() =>
      VariableSchema.parse({ name: "DB_URL", kind: "encrypted" }),
    ).toThrow();
  });
});

describe("FunctionSchema", () => {
  it("parses a function with and without its types", () => {
    const data = { name: "handleSignup", description: "handles user signup", serviceId: "svc-1" };
    expect(FunctionSchema.parse(data)).toEqual(data);
    const typed = { ...data, inputDataTypeId: "dt-in", outputDataTypeId: "dt-out" };
    expect(FunctionSchema.parse(typed)).toEqual(typed);
  });

  it("leaves the existence of the service and the types to the specification", () => {
    expect(() => FunctionSchema.parse({ name: "x", description: "" })).toThrow();
    const functions: Record<string, { serviceId?: string; inputDataTypeId?: string; outputDataTypeId?: string }> = {
      none: {},
      lost: { serviceId: "svc-gone" },
      fine: { serviceId: "svc-1", inputDataTypeId: "dt", outputDataTypeId: "dt-gone" },
    };
    expect(functionIssues({ functions, services: { "svc-1": {} }, dataTypes: { dt: {} } })).toEqual([
      [["none", "serviceId"], "Function names a service that does not exist"],
      [["lost", "serviceId"], "Function names a service that does not exist"],
      [["fine", "outputDataTypeId"], "Function names an output data type that does not exist"],
    ]);
  });
});

describe("ActorSchema", () => {
  it("parses the three identities and refuses a named one", () => {
    expect(ActorSchema.safeParse({ name: "World", identity: { kind: "public" } }).success).toBe(true);
    expect(ActorSchema.safeParse({ name: "Signed in", identity: { kind: "authenticated" } }).success).toBe(true);
    expect(ActorSchema.safeParse({ name: "Admin", identity: { kind: "role", role: "admin" } }).success).toBe(true);
    expect(ActorSchema.safeParse({ name: "Admin", identity: { kind: "role", role: "no spaces" } }).success).toBe(false);
    expect(ActorSchema.safeParse({ name: "Admin", identity: { kind: "named" } }).success).toBe(false);
  });
});

describe("WorkloadSchema", () => {
  it("takes a folder name and at least one service; a service is in at most one workload", () => {
    expect(WorkloadSchema.safeParse({ name: "shop", serviceIds: ["a"] }).success).toBe(true);
    expect(WorkloadSchema.safeParse({ name: "Shop", serviceIds: ["a"] }).success).toBe(false);
    expect(WorkloadSchema.safeParse({ name: "shop", serviceIds: [] }).success).toBe(false);
    expect(
      workloadIssues({
        services: { a: {}, b: {} },
        workloads: { w1: { name: "one", serviceIds: ["a"] }, w2: { name: "one", serviceIds: ["a", "c"] } },
      }),
    ).toEqual([
      [["w2", "name"], "Two workloads have the same name"],
      [["w2", "serviceIds", "0"], "A service is in at most one workload"],
      [["w2", "serviceIds", "1"], "Workload names a service that does not exist"],
    ]);
    expect(workloadOf({ workloads: { w1: { name: "one", serviceIds: ["a"] } } }, "a")).toBe("w1");
    expect(workloadOf({ workloads: {} }, "b")).toBe("b");
  });
});

describe("FlowSchema", () => {
  it("parses nodes and edges and refuses a node without a position", () => {
    const flow = {
      name: "Checkout",
      nodes: { a: { ref: { type: "endpoint" as const, id: "e-1" }, position: pos } },
      edges: { x: { connectionId: "cn_abc", fromNode: "a", toNode: "a" } },
    };
    expect(FlowSchema.parse(flow)).toEqual(flow);
    expect(FlowSchema.safeParse({ ...flow, nodes: { a: { ref: { type: "endpoint", id: "e-1" } } } }).success).toBe(false);
  });
});

describe("CronJobSchema", () => {
  const cronJob = {
    name: "purge-carts",
    description: "Nightly",
    schedule: "30 3 * * *",
  };

  it("parses a cron job and defaults the time zone to UTC", () => {
    expect(CronJobSchema.parse(cronJob)).toEqual({
      ...cronJob,
      timezone: "UTC",
    });
    expect(
      CronJobSchema.parse({ ...cronJob, timezone: "Europe/Berlin" }).timezone,
    ).toBe("Europe/Berlin");
  });

  it.each([
    [{ name: "" }, "Name is required"],
    [{ schedule: "61 * * * *" }, "Invalid cron schedule"],
    [{ timezone: "Mars/Olympus" }, "Unknown IANA time zone"],
  ])("refuses %p", (overrides, message) => {
    const result = CronJobSchema.safeParse({ ...cronJob, ...overrides });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message)).toContain(
      message,
    );
  });
});

describe("DerivationSchema", () => {
  it("parses a valid derivation", () => {
    const data = { dataTypeId: "dt-child", baseDataTypeId: "dt-base" };
    expect(DerivationSchema.parse(data)).toEqual(data);
  });

  it("rejects missing baseDataTypeId", () => {
    expect(() => DerivationSchema.parse({ dataTypeId: "dt-child" })).toThrow();
  });
});

describe("PluginReferenceSchema", () => {
  const reference = {
    id: "genara/zod",
    version: "1.0.0",
    enabled: true,
    configuration: { strategy: "zod" },
    serviceIds: [],
  };

  it("parses a reverse-DNS reference with its parameters", () => {
    const parsed = PluginReferenceSchema.parse(reference);
    expect(parsed.id).toBe("genara/zod");
    expect(parsed.configuration.strategy).toBe("zod");
  });

  it("rejects an id that is not reverse-DNS", () => {
    expect(() =>
      PluginReferenceSchema.parse({ ...reference, id: "zod" }),
    ).toThrow();
  });

  it("carries per-service overrides keyed by service id, and leaves them absent otherwise", () => {
    const parsed = PluginReferenceSchema.parse({
      ...reference,
      serviceConfiguration: { svc_1: { options: { replicas: 3 } } },
    });
    expect(parsed.serviceConfiguration?.svc_1).toEqual({
      options: { replicas: 3 },
    });
    expect(
      PluginReferenceSchema.parse(reference).serviceConfiguration,
    ).toBeUndefined();
    expect(() =>
      PluginReferenceSchema.parse({
        ...reference,
        serviceConfiguration: { "not a service id": {} },
      }),
    ).toThrow();
  });

  it("carries the fields a plugin refines, and leaves them absent otherwise", () => {
    const parsed = PluginReferenceSchema.parse({
      ...reference,
      refinements: [{ fieldId: "field_1", type: "MONEY" }],
    });
    expect(parsed.refinements).toEqual([{ fieldId: "field_1", type: "MONEY" }]);
    expect(PluginReferenceSchema.parse(reference).refinements).toBeUndefined();
    expect(() =>
      PluginReferenceSchema.parse({
        ...reference,
        refinements: [{ fieldId: "not a field id", type: "MONEY" }],
      }),
    ).toThrow();
  });

  it("carries the cron jobs a plugin runs, and leaves them absent otherwise", () => {
    const parsed = PluginReferenceSchema.parse({
      ...reference,
      cronJobIds: ["job_1"],
    });
    expect(parsed.cronJobIds).toEqual(["job_1"]);
    expect(PluginReferenceSchema.parse(reference).cronJobIds).toBeUndefined();
    expect(() =>
      PluginReferenceSchema.parse({
        ...reference,
        cronJobIds: ["not a job id"],
      }),
    ).toThrow();
  });

  it("takes a reverse-DNS id, a namespace path and the pin at rest, and nothing else", () => {
    const uuid = "0b6f2a3e-4c5d-4e6f-8a7b-0000000000a1";
    for (const id of [
      "genara/zod",
      "genara/zod",
      "acme/team-x/zod",
      `${uuid}/zod`,
    ]) {
      expect(
        PluginReferenceSchema.safeParse({ ...reference, id }).success,
      ).toBe(true);
    }
    for (const id of [
      "zod",
      "Genara/zod",
      "genara//zod",
      "genara/",
      "/zod",
      "genara/Zod",
      "acme/1x",
      `${uuid}/Zod`,
      `${uuid.toUpperCase()}/zod`,
    ]) {
      expect(
        PluginReferenceSchema.safeParse({ ...reference, id }).success,
      ).toBe(false);
    }
  });

  it("carries the external tools a plugin is installed on, and leaves them absent otherwise", () => {
    const parsed = PluginReferenceSchema.parse({
      ...reference,
      toolIds: ["tool_1"],
    });
    expect(parsed.toolIds).toEqual(["tool_1"]);
    expect(PluginReferenceSchema.parse(reference).toolIds).toBeUndefined();
    expect(() =>
      PluginReferenceSchema.parse({ ...reference, toolIds: ["not a tool id"] }),
    ).toThrow();
  });

  // A range would let the same specification render differently on two days.
  it("rejects a version range", () => {
    expect(() =>
      PluginReferenceSchema.parse({ ...reference, version: "^1.0.0" }),
    ).toThrow();
  });

  // Optional, not defaulted (9.1.1): a defaulted field is REQUIRED in z.infer's output type,
  // which broke every literal that builds a whole specification in TypeScript.
  it("leaves plugins absent rather than defaulting it, so a literal need not supply it", () => {
    const withoutPlugins = {
      name: "Legacy",
      slug: "legacy",
      variables: {},
      dataTypes: {},
      derivations: {},
      fields: {},
      services: {},
      events: {},
      endpoints: {},
      functions: {},
      connections: {},
      flows: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
    };

    expect(
      ProjectSpecificationSchema.parse(withoutPlugins).plugins,
    ).toBeUndefined();
  });

  it("still parses a specification that does carry plugins", () => {
    const withPlugins = {
      name: "Modern",
      slug: "modern",
      variables: {},
      dataTypes: {},
      derivations: {},
      fields: {},
      services: {},
      events: {},
      endpoints: {},
      functions: {},
      connections: {},
      flows: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
      plugins: [reference],
    };

    expect(ProjectSpecificationSchema.parse(withPlugins).plugins).toEqual([
      reference,
    ]);
  });
});

describe("VariableServiceAssociationValue", () => {
  it("parses valid association", () => {
    const data = { serviceId: "svc-1", variableId: "DB_URL" };
    expect(VariableServiceAssociationValue.parse(data)).toEqual(data);
  });

  it("rejects missing variableId", () => {
    expect(() =>
      VariableServiceAssociationValue.parse({ serviceId: "svc-1" }),
    ).toThrow();
  });
});

describe("EndpointResponseAssociation", () => {
  it("parses valid association", () => {
    const data = {
      endpointId: "ep-1",
      dataTypeId: "dt-1",
      httpStatusCode: 200,
    };
    expect(EndpointResponseAssociation.parse(data)).toMatchObject(data);
  });

  it("parses with optional isArray", () => {
    const data = {
      endpointId: "ep-1",
      dataTypeId: "dt-1",
      isArray: true,
      httpStatusCode: 200,
    };
    expect(EndpointResponseAssociation.parse(data).isArray).toBe(true);
  });

  it("rejects missing endpointId", () => {
    expect(() =>
      EndpointResponseAssociation.parse({ dataTypeId: "dt-1" }),
    ).toThrow();
  });
});

describe("ProjectSpecificationSchema", () => {
  const validProject: ProjectSpecification = {
    name: "MyApp",
    description: "Test project",
    variables: {},
    dataTypes: {},
    derivations: {},
    fields: {},
    services: {},
    events: {},
    endpoints: {},
    functions: {},
    connections: {},
    flows: {},
    variableServiceAssociations: {},
    endpointResponseDataTypeAssociations: {},
    slug: "my-project",
  };

  it("parses a valid empty project", () => {
    expect(ProjectSpecificationSchema.parse(validProject).name).toBe("MyApp");
  });

  it("rejects missing name", () => {
    const { name, ...rest } = validProject;
    expect(() => ProjectSpecificationSchema.parse(rest)).toThrow();
  });

  // A stored 8.x specification still carries `repository`; it must keep parsing.
  it("drops the pre-9.0.0 repository key", () => {
    const parsed = ProjectSpecificationSchema.parse({
      ...validProject,
      repository: { layout: "mono" },
    });
    expect(parsed).not.toHaveProperty("repository");
  });

  // The spec always reaches a consumer as JSON (HTTP, spec.json), so the schema has
  // to accept the ISO string a Date turns into on the way.
  it("accepts a spec that went through JSON.stringify/parse", () => {
    const withDates = {
      ...validProject,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z"),
    };
    const roundTripped = JSON.parse(JSON.stringify(withDates));

    expect(typeof roundTripped.createdAt).toBe("string");
    const parsed = ProjectSpecificationSchema.parse(roundTripped);
    expect(parsed.createdAt).toBeInstanceOf(Date);
    expect(parsed.createdAt?.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("still accepts real Date instances", () => {
    const parsed = ProjectSpecificationSchema.parse({
      ...validProject,
      createdAt: new Date("2026-01-01T00:00:00.000Z"),
    });
    expect(parsed.createdAt).toBeInstanceOf(Date);
  });

  it("rejects a date that is neither a Date nor a parsable string", () => {
    expect(() =>
      ProjectSpecificationSchema.parse({
        ...validProject,
        createdAt: "not-a-date",
      }),
    ).toThrow();
  });

  it.each(["my-project", "a", "a1-b2-c3"])(
    "accepts the safe slug %p",
    (slug) => {
      expect(
        ProjectSpecificationSchema.parse({ ...validProject, slug }).slug,
      ).toBe(slug);
    },
  );

  // These all passed before: slugPattern allowed emoji, spaces, uppercase and `+`,
  // while the producing service already enforced the strict form.
  it.each([
    "My-Project",
    "my project",
    "my_project",
    "rocket🚀",
    "a+b",
    "-lead",
    "trail-",
  ])("rejects the unsafe slug %p", (slug) => {
    expect(() =>
      ProjectSpecificationSchema.parse({ ...validProject, slug }),
    ).toThrow();
  });
});
