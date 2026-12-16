import { describe, it, expect } from "bun:test";
import {
  AccessEntrySchema,
  AUTHENTICATED_ACTOR_REF,
  isDenyAllEntry,
  DataTypeSchema,
  DerivationSchema,
  EndpointSchema,
  EventSchema,
  FieldConstraintsSchema,
  FieldSchema,
  PluginReferenceSchema,
  ProcessSchema,
  CronJobSchema,
  processIssues,
  ServiceSchema,
  VariableSchema,
  WorkflowActorElementSchema,
  WorkflowConnectorSchema,
  WorkflowElementSchema,
  WorkflowEndpointElementSchema,
  WorkflowEventElementSchema,
  EventTypeSchema,
  WorkflowPatternSchema,
  WorkflowInteractionTypeSchema,
  WorkflowPositionSchema,
  WorkflowProcessElementSchema,
  WorkflowSchema,
  VariableServiceAssociationValue,
  EndpointResponseAssociation,
  ProjectSpecificationSchema,
  type ProjectSpecification,
  Method,
} from "@/types/index.js";

const pos = { x: 10, y: 20 };

describe("WorkflowPositionSchema", () => {
  it("parses valid position", () => {
    expect(WorkflowPositionSchema.parse(pos)).toEqual(pos);
  });

  it("rejects missing x", () => {
    expect(() => WorkflowPositionSchema.parse({ y: 5 })).toThrow();
  });
});

describe("AccessEntrySchema", () => {
  it("parses a valid SERVICE entry", () => {
    const data = {
      endpointId: "ep-1",
      actorType: "SERVICE" as const,
      actorRef: "svc-1",
      serviceId: "svc-1",
      description: "test",
      allowed: true,
    };
    expect(AccessEntrySchema.parse(data)).toEqual(data);
  });

  it("parses a valid NAMED_ACTOR entry without a serviceId", () => {
    const data = {
      endpointId: "ep-1",
      actorType: "NAMED_ACTOR" as const,
      actorRef: "World",
      description: "public access",
      allowed: true,
    };
    expect(AccessEntrySchema.parse(data)).toEqual(data);
  });

  it("parses a ROLE entry such as admin or order-manager without a serviceId", () => {
    for (const actorRef of [
      "admin",
      "order-manager",
      "billing.reader",
      "ops_2",
    ]) {
      const data = {
        endpointId: "ep-1",
        actorType: "ROLE" as const,
        actorRef,
        allowed: true,
      };
      expect(AccessEntrySchema.parse(data)).toEqual(data);
    }
  });

  it("rejects a ROLE name with whitespace, a leading dash or a quote", () => {
    for (const actorRef of ["order manager", "-admin", "admin'", ".admin"]) {
      const result = AccessEntrySchema.safeParse({
        endpointId: "ep-1",
        actorType: "ROLE",
        actorRef,
        allowed: true,
      });
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.path).toEqual(["actorRef"]);
    }
  });

  it("rejects a ROLE entry that carries a serviceId", () => {
    const result = AccessEntrySchema.safeParse({
      endpointId: "ep-1",
      actorType: "ROLE",
      actorRef: "admin",
      serviceId: "svc-1",
      allowed: true,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([
      ["serviceId"],
    ]);
  });

  it("parses an AUTHENTICATED entry with the fixed actorRef, allowed or as the deny-all marker", () => {
    for (const allowed of [true, false]) {
      const data = {
        endpointId: "ep-1",
        actorType: "AUTHENTICATED" as const,
        actorRef: AUTHENTICATED_ACTOR_REF,
        allowed,
      };
      expect(AccessEntrySchema.parse(data)).toEqual(data);
      expect(isDenyAllEntry(data)).toBe(!allowed);
    }
    expect(isDenyAllEntry({ actorType: "ROLE", allowed: false })).toBe(false);
  });

  it("rejects an AUTHENTICATED entry with another actorRef or a serviceId", () => {
    for (const actorRef of ["admin", "World", "**"]) {
      const result = AccessEntrySchema.safeParse({
        endpointId: "ep-1",
        actorType: "AUTHENTICATED",
        actorRef,
        allowed: true,
      });
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([
        ["actorRef"],
      ]);
    }
    const withService = AccessEntrySchema.safeParse({
      endpointId: "ep-1",
      actorType: "AUTHENTICATED",
      actorRef: "*",
      serviceId: "svc-1",
      allowed: true,
    });
    expect(withService.error?.issues.map((issue) => issue.path)).toEqual([
      ["serviceId"],
    ]);
  });

  it("rejects a SERVICE or NAMED_ACTOR ref outside the name pattern, such as the AUTHENTICATED ref", () => {
    for (const actorType of ["SERVICE", "NAMED_ACTOR"]) {
      const result = AccessEntrySchema.safeParse({
        endpointId: "ep-1",
        actorType,
        actorRef: "*",
        allowed: true,
      });
      expect(result.error?.issues.map((issue) => issue.path)).toEqual([
        ["actorRef"],
      ]);
    }
  });

  it("rejects missing allowed field", () => {
    expect(() =>
      AccessEntrySchema.parse({
        endpointId: "ep-1",
        actorType: "SERVICE",
        actorRef: "svc-1",
        description: "",
      }),
    ).toThrow();
  });

  it("rejects an unknown actorType", () => {
    expect(() =>
      AccessEntrySchema.parse({
        endpointId: "ep-1",
        actorType: "ROBOT",
        actorRef: "svc-1",
        allowed: true,
      }),
    ).toThrow();
  });
});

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

describe("ProcessSchema", () => {
  it("parses a valid process", () => {
    const data = {
      name: "handleSignup",
      description: "handles user signup",
      serviceId: "svc-1",
    };
    expect(ProcessSchema.parse(data)).toEqual(data);
  });

  it("leaves the existence of the service to the specification", () => {
    expect(() => ProcessSchema.parse({ name: "x", description: "" })).toThrow();
    const processes: Record<
      string,
      { serviceId?: string; name: string; description: string }
    > = {
      none: { name: "a", description: "" },
      lost: { name: "c", description: "", serviceId: "svc-gone" },
      fine: { name: "e", description: "", serviceId: "svc-1" },
    };
    expect(processIssues({ processes, services: { "svc-1": {} } })).toEqual([
      [["none", "serviceId"], "Process names a service that does not exist"],
      [["lost", "serviceId"], "Process names a service that does not exist"],
    ]);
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
      workflows: {},
      processes: {},
      accessControlAllowList: {},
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
      workflows: {},
      processes: {},
      accessControlAllowList: {},
      variableServiceAssociations: {},
      endpointResponseDataTypeAssociations: {},
      plugins: [reference],
    };

    expect(ProjectSpecificationSchema.parse(withPlugins).plugins).toEqual([
      reference,
    ]);
  });
});

describe("WorkflowConnectorSchema", () => {
  it("parses a valid connector", () => {
    const data = { originId: "el-1", destinationId: "el-2" };
    expect(WorkflowConnectorSchema.parse(data)).toEqual(data);
  });
});

describe("WorkflowEndpointElementSchema", () => {
  it("parses a valid endpoint element", () => {
    const data = {
      type: "endpoint" as const,
      endpointId: "ep-1",
      position: pos,
    };
    expect(WorkflowEndpointElementSchema.parse(data).endpointId).toBe("ep-1");
  });

  it("rejects wrong type literal", () => {
    expect(() =>
      WorkflowEndpointElementSchema.parse({
        type: "event",
        endpointId: "ep-1",
        position: pos,
      }),
    ).toThrow();
  });
});

describe("WorkflowEventElementSchema", () => {
  it("parses a valid event element", () => {
    const data = {
      type: "event" as const,
      eventId: "evt-1",
      eventType: "start" as const,
      position: pos,
    };
    expect(WorkflowEventElementSchema.parse(data).eventId).toBe("evt-1");
  });

  it("rejects invalid eventType", () => {
    expect(() =>
      WorkflowEventElementSchema.parse({
        type: "event",
        eventId: "evt-1",
        eventType: "unknown",
        position: pos,
      }),
    ).toThrow();
  });
});

describe("WorkflowActorElementSchema", () => {
  it("parses a valid actor element", () => {
    const data = {
      type: "actor" as const,
      name: "Customer",
      description: "",
      position: pos,
    };
    expect(WorkflowActorElementSchema.parse(data).name).toBe("Customer");
  });

  it("rejects wrong type literal", () => {
    expect(() =>
      WorkflowActorElementSchema.parse({
        type: "endpoint",
        name: "x",
        description: "",
        position: pos,
      }),
    ).toThrow();
  });
});

describe("WorkflowProcessElementSchema", () => {
  it("parses a valid process element", () => {
    const data = {
      type: "process" as const,
      processId: "proc-1",
      position: pos,
    };
    expect(WorkflowProcessElementSchema.parse(data).processId).toBe("proc-1");
  });

  it("rejects missing processId", () => {
    expect(() =>
      WorkflowProcessElementSchema.parse({ type: "process", position: pos }),
    ).toThrow();
  });
});

describe("WorkflowElementSchema (union)", () => {
  it("parses an endpoint element", () => {
    const data = {
      type: "endpoint" as const,
      endpointId: "ep-1",
      position: pos,
    };
    expect(WorkflowElementSchema.parse(data)).toMatchObject({
      type: "endpoint",
    });
  });

  it("parses an event element", () => {
    const data = {
      type: "event" as const,
      eventId: "evt-1",
      eventType: "end" as const,
      position: pos,
    };
    expect(WorkflowElementSchema.parse(data)).toMatchObject({ type: "event" });
  });

  it("parses a process element", () => {
    const data = {
      type: "process" as const,
      processId: "proc-1",
      position: pos,
    };
    expect(WorkflowElementSchema.parse(data)).toMatchObject({
      type: "process",
    });
  });

  it("parses an actor element", () => {
    const data = {
      type: "actor" as const,
      name: "Admin",
      description: "",
      position: pos,
    };
    expect(WorkflowElementSchema.parse(data)).toMatchObject({ type: "actor" });
  });

  it("rejects unknown type", () => {
    expect(() =>
      WorkflowElementSchema.parse({ type: "unknown", position: pos }),
    ).toThrow();
  });
});

describe("EventTypeSchema", () => {
  it("accepts start", () => {
    expect(EventTypeSchema.parse("start")).toBe("start");
  });

  it("accepts end", () => {
    expect(EventTypeSchema.parse("end")).toBe("end");
  });

  it("accepts intermediate", () => {
    expect(EventTypeSchema.parse("intermediate")).toBe("intermediate");
  });

  it("rejects invalid value", () => {
    expect(() => EventTypeSchema.parse("begin")).toThrow();
  });
});

describe("WorkflowPatternSchema", () => {
  it("accepts valid patterns", () => {
    expect(WorkflowPatternSchema.parse("actor-endpoint-service")).toBe(
      "actor-endpoint-service",
    );
    expect(WorkflowPatternSchema.parse("service-triggers-event")).toBe(
      "service-triggers-event",
    );
  });

  it("rejects invalid pattern", () => {
    expect(() => WorkflowPatternSchema.parse("unknown-pattern")).toThrow();
  });
});

describe("WorkflowInteractionTypeSchema", () => {
  it("accepts calls, triggers, starts", () => {
    expect(WorkflowInteractionTypeSchema.parse("calls")).toBe("calls");
    expect(WorkflowInteractionTypeSchema.parse("triggers")).toBe("triggers");
    expect(WorkflowInteractionTypeSchema.parse("starts")).toBe("starts");
  });

  it("rejects invalid value", () => {
    expect(() => WorkflowInteractionTypeSchema.parse("fires")).toThrow();
  });
});

describe("WorkflowSchema", () => {
  it("parses a minimal workflow", () => {
    const data = {
      name: "Flow",
      description: "",
      elements: {},
      connectors: {},
    };
    expect(WorkflowSchema.parse(data).name).toBe("Flow");
  });

  it("rejects missing connectors", () => {
    expect(() =>
      WorkflowSchema.parse({ name: "Flow", description: "", elements: {} }),
    ).toThrow();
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
    workflows: {},
    processes: {},
    accessControlAllowList: {},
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
