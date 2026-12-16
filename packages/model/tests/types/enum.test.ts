import { describe, expect, it } from "bun:test";
import {
  ENUM_ISSUES,
  EnumSchema,
  ProjectSpecificationSchema,
  collectEnumIssues,
  collectEnumUseIssues,
  listEnumColumnTypes,
  listEnumFieldTypes,
  type EnumDefinition,
  type ProjectSpecification,
} from "@/types/index.js";

const kindEnum: EnumDefinition = {
  name: "ActivityKind",
  kind: "string",
  members: [
    { name: "Login", value: "login" },
    { name: "Pat created", value: "pat_created" },
  ],
};

const levelEnum: EnumDefinition = {
  name: "Level",
  kind: "number",
  members: [
    { name: "Low", value: 1 },
    { name: "High", value: 2 },
  ],
};

const spec: ProjectSpecification = {
  name: "Inbox",
  slug: "inbox",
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
  databases: { "db-main": { name: "maindb" } },
  enums: { "e-kind": kindEnum, "e-level": levelEnum },
};

const withColumn = (column: Record<string, unknown>) =>
  ProjectSpecificationSchema.safeParse({
    ...spec,
    tables: {
      "t-activity": {
        databaseId: "db-main",
        name: "activity",
        columns: [
          { id: "c-id", name: "id", type: "uuid", primaryKey: true },
          { id: "c-kind", name: "kind", type: "text", ...column },
        ],
        foreignKeys: [],
      },
    },
  });

const withField = (field: Record<string, unknown>) =>
  ProjectSpecificationSchema.safeParse({
    ...spec,
    fields: {
      "f-kind": {
        name: "kind",
        parentDataTypeId: "dt-x",
        isRequired: true,
        dataTypeId: "STRING",
        ...field,
      },
    },
  });

const messages = (result: {
  success: boolean;
  error?: { issues: { message: string }[] };
}) =>
  result.success ? [] : result.error!.issues.map((issue) => issue.message);

describe("EnumSchema", () => {
  it("takes string and number enums", () => {
    expect(EnumSchema.parse(kindEnum).members).toHaveLength(2);
    expect(EnumSchema.parse(levelEnum).kind).toBe("number");
  });

  it("rejects an enum without members and a fractional number value", () => {
    expect(EnumSchema.safeParse({ ...kindEnum, members: [] }).success).toBe(
      false,
    );
    expect(
      EnumSchema.safeParse({
        ...levelEnum,
        members: [{ name: "Low", value: 1.5 }],
      }).success,
    ).toBe(false);
  });

  it("stays valid inside a specification and an old specification needs none", () => {
    expect(ProjectSpecificationSchema.safeParse(spec).success).toBe(true);
    expect(
      ProjectSpecificationSchema.safeParse({ ...spec, enums: undefined })
        .success,
    ).toBe(true);
  });
});

describe("collectEnumIssues", () => {
  it("reports duplicate names and values and a value of the wrong kind", () => {
    const broken: EnumDefinition = {
      name: "ActivityKind",
      kind: "string",
      members: [
        { name: "Login", value: "login" },
        { name: "Login", value: "login" },
        { name: "Other", value: 3 },
      ],
    };
    const found = collectEnumIssues("e-copy", broken, {
      enums: { "e-kind": kindEnum },
    }).map(([, message]) => message);
    expect(found).toEqual([
      ENUM_ISSUES.nameTaken,
      ENUM_ISSUES.memberNameTaken,
      ENUM_ISSUES.memberValueTaken,
      ENUM_ISSUES.valueKind,
    ]);
  });

  it("finds nothing in a clean enum and ignores itself as a namesake", () => {
    expect(collectEnumIssues("e-kind", kindEnum, spec)).toEqual([]);
  });

  it("is reported through the specification", () => {
    const result = ProjectSpecificationSchema.safeParse({
      ...spec,
      enums: { "e-a": kindEnum, "e-b": kindEnum },
    });
    expect(messages(result)).toContain(ENUM_ISSUES.nameTaken);
  });
});

describe("a column that references an enum", () => {
  it("is valid with a matching type and a subset of the values", () => {
    expect(
      withColumn({ enumId: "e-kind", enumValues: ["login"] }).success,
    ).toBe(true);
    expect(withColumn({ enumId: "e-level", type: "integer" }).success).toBe(
      true,
    );
    expect(withColumn({ enumId: "e-level", type: "bigint" }).success).toBe(
      true,
    );
  });

  it("must name an enum that exists", () => {
    expect(messages(withColumn({ enumId: "e-missing" }))).toEqual([
      ENUM_ISSUES.enumMissing,
    ]);
  });

  it("needs the column type of the enum kind", () => {
    expect(messages(withColumn({ enumId: "e-kind", type: "integer" }))).toEqual(
      [ENUM_ISSUES.columnType],
    );
    expect(messages(withColumn({ enumId: "e-level" }))).toEqual([
      ENUM_ISSUES.columnType,
    ]);
  });

  it("names only values the enum has, once each, and only with an enum", () => {
    expect(
      messages(withColumn({ enumId: "e-kind", enumValues: ["logout"] })),
    ).toEqual([ENUM_ISSUES.valueNotMember]);
    expect(
      messages(
        withColumn({ enumId: "e-kind", enumValues: ["login", "login"] }),
      ),
    ).toEqual([ENUM_ISSUES.valueTaken]);
    expect(messages(withColumn({ enumValues: ["login"] }))).toEqual([
      ENUM_ISSUES.valuesWithoutEnum,
    ]);
  });
});

describe("a data type field that references an enum", () => {
  it("shares the same checks as a column", () => {
    expect(
      withField({ enumId: "e-kind", enumValues: ["pat_created"] }).success,
    ).toBe(true);
    expect(messages(withField({ enumId: "e-missing" }))).toEqual([
      ENUM_ISSUES.enumMissing,
    ]);
    expect(
      messages(withField({ enumId: "e-kind", enumValues: ["logout"] })),
    ).toEqual([ENUM_ISSUES.valueNotMember]);
  });

  it("takes STRING for a string enum and INTEGER for a number enum", () => {
    expect(withField({ enumId: "e-kind", dataTypeId: "string" }).success).toBe(
      true,
    );
    expect(
      withField({ enumId: "e-level", dataTypeId: "INTEGER" }).success,
    ).toBe(true);
    expect(
      messages(withField({ enumId: "e-kind", dataTypeId: "INTEGER" })),
    ).toEqual([ENUM_ISSUES.fieldType]);
    expect(
      messages(withField({ enumId: "e-level", dataTypeId: "STRING" })),
    ).toEqual([ENUM_ISSUES.fieldType]);
    expect(
      messages(withField({ enumId: "e-kind", dataTypeId: "dt-custom" })),
    ).toEqual([ENUM_ISSUES.fieldType]);
  });

  it("resolves a predefined data type by its name, not its id", () => {
    const result = ProjectSpecificationSchema.safeParse({
      ...spec,
      dataTypes: {
        dt_string: { name: "String", isPredefined: true },
        dt_custom: { name: "String" },
      },
      fields: {
        a: {
          name: "a",
          parentDataTypeId: "dt-x",
          isRequired: true,
          dataTypeId: "dt_string",
          enumId: "e-kind",
        },
        b: {
          name: "b",
          parentDataTypeId: "dt-x",
          isRequired: true,
          dataTypeId: "dt_custom",
          enumId: "e-kind",
        },
      },
    });
    expect(messages(result)).toEqual([ENUM_ISSUES.fieldType]);
  });

  it("is plain without an enum", () => {
    expect(withField({}).success).toBe(true);
    expect(collectEnumUseIssues({}, spec)).toEqual([]);
  });
});

describe("listEnumColumnTypes", () => {
  it("maps the kind to the column types that can hold it", () => {
    expect(listEnumColumnTypes("string")).toEqual(["text"]);
    expect(listEnumColumnTypes("number")).toEqual(["integer", "bigint"]);
  });

  it("maps the kind to the predefined field types", () => {
    expect(listEnumFieldTypes("string")).toEqual(["STRING"]);
    expect(listEnumFieldTypes("number")).toEqual(["INTEGER"]);
  });
});
