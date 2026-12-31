import { describe, expect, it } from "bun:test";
import {
  ProjectSpecificationSchema,
  TableSchema,
  findColumn,
  isLogicalReference,
  listColumnNames,
  primaryKeyIdsOf,
  primaryKeyOf,
  resolveColumnName,
  tableIssues,
  type ProjectSpecification,
  type Table,
} from "@/types/index.js";

const spec: ProjectSpecification = {
  name: "Inbox",
  slug: "inbox",
  variables: {},
  dataTypes: {},
  derivations: {},
  fields: {},
  services: {
    "svc-inbox": { name: "inbox-service" },
    "svc-user": { name: "user-service" },
  } as ProjectSpecification["services"],
  events: {},
  endpoints: {},
  functions: {},
  connections: {},
  flows: {},
  variableServiceAssociations: {},
  endpointResponseDataTypeAssociations: {},
  databases: { "db-inbox": { name: "inboxdb" }, "db-user": { name: "userdb" } },
};

const entry: Table = {
  databaseId: "db-inbox",
  name: "entry",
  columns: [
    { id: "c-id", name: "id", type: "uuid", primaryKey: true },
    { id: "c-kind", name: "kind", type: "text" },
  ],
  foreignKeys: [],
};

const users: Table = {
  databaseId: "db-user",
  name: "users",
  columns: [{ id: "c-id", name: "id", type: "uuid", primaryKey: true }],
  foreignKeys: [],
};

const entryRead = (overrides: Partial<Table> = {}): Table => ({
  databaseId: "db-inbox",
  name: "entry_read",
  columns: [
    { id: "c-entry_id", name: "entry_id", type: "uuid", primaryKey: true },
    { id: "c-user_id", name: "user_id", type: "uuid", primaryKey: true },
    { id: "c-read_at", name: "read_at", type: "timestamptz", default: "now()" },
  ],
  foreignKeys: [
    {
      columnIds: ["c-entry_id"],
      targetTableId: "t-entry",
      targetColumnIds: ["c-id"],
      onDelete: "Cascade",
    },
    {
      columnIds: ["c-user_id"],
      targetTableId: "t-users",
      targetColumnIds: ["c-id"],
    },
  ],
  ...overrides,
});

const parse = (tables: Record<string, Table>) =>
  ProjectSpecificationSchema.safeParse({ ...spec, tables });
const messages = (result: ReturnType<typeof parse>) =>
  result.success ? [] : result.error.issues.map((issue) => issue.message);

describe("TableSchema", () => {
  it("takes a composite primary key and a column default", () => {
    const parsed = TableSchema.parse(entryRead());
    expect(primaryKeyOf(parsed)).toEqual(["entry_id", "user_id"]);
    expect(parsed.columns[2]?.default).toBe("now()");
  });

  it("takes a list type reference and drops the retired isArray flag", () => {
    const column = (extra: object) =>
      TableSchema.parse({
        ...entry,
        columns: [
          { id: "c-id", name: "id", type: "uuid", primaryKey: true },
          { id: "c-tags", name: "tags", type: "text", ...extra },
        ],
      }).columns[1];
    expect(
      column({ listType: "genara/monolith-postgres/array" })?.listType,
    ).toBe("genara/monolith-postgres/array");
    // A pin may start with a digit.
    expect(
      column({
        listType:
          "3f8a1c52-6d47-4b90-a2e3-7c5d9b0e1f64/monolith-postgres/array",
      })?.listType,
    ).toBe("3f8a1c52-6d47-4b90-a2e3-7c5d9b0e1f64/monolith-postgres/array");
    expect(column({ isArray: true })).toEqual({
      id: "c-tags",
      name: "tags",
      type: "text",
    });
    expect(
      TableSchema.safeParse({
        ...entry,
        columns: [
          { id: "c-id", name: "id", type: "uuid", primaryKey: true },
          { id: "c-tags", name: "tags", type: "text", listType: "array" },
        ],
      }).success,
    ).toBe(false);
  });

  it("takes the float8 column type", () => {
    const table = {
      ...entry,
      columns: [
        ...entry.columns,
        {
          id: "c-ratio",
          name: "ratio",
          type: "float8" as const,
          nullable: true,
        },
      ],
    };
    expect(TableSchema.parse(table).columns[2]).toEqual({
      id: "c-ratio",
      name: "ratio",
      type: "float8",
      nullable: true,
    });
  });

  it("refuses a name that is no SQL identifier, an unknown type and a table without columns", () => {
    for (const name of ["Entry Log", "1entry", "entry-log", 'e"x', "größe"])
      expect(TableSchema.safeParse({ ...entry, name }).success).toBe(false);
    expect(
      TableSchema.safeParse({ ...entry, name: "x".repeat(64) }).success,
    ).toBe(false);
    expect(
      TableSchema.safeParse({
        ...entry,
        columns: [{ id: "c-id", name: "id", type: "varchar" }],
      }).success,
    ).toBe(false);
    expect(TableSchema.safeParse({ ...entry, columns: [] }).success).toBe(
      false,
    );
  });
});

describe("names with upper-case letters", () => {
  const cased = {
    ...entry,
    name: "UserProfile",
    columns: [
      { id: "c-id", name: "userId", type: "uuid" as const, primaryKey: true },
      { id: "c-at", name: "createdAt", type: "timestamptz" as const },
    ],
    foreignKeys: [],
    indexes: [
      { name: "byCreatedAt", unique: false, columns: [{ columnId: "c-at" }] },
    ],
  };

  it("keeps them as they are", () => {
    const result = parse({ "t-a": cased });
    expect(messages(result)).toEqual([]);
    expect(TableSchema.parse(cased).columns[0]!.name).toBe("userId");
  });

  it("refuses two names that differ only in upper and lower case", () => {
    const twice = parse({
      "t-a": {
        ...cased,
        columns: [
          ...cased.columns,
          { id: "c-low", name: "userid", type: "uuid" as const },
        ],
        indexes: [
          ...cased.indexes,
          { ...cased.indexes[0]!, name: "bycreatedat" },
        ],
      },
      "t-b": { ...cased, name: "userprofile" },
    });
    expect(twice.success).toBe(false);
    expect(messages(twice)).toContain("Column names must be unique in a table");
    expect(messages(twice)).toContain("Index names must be unique in a table");
    expect(messages(twice)).toContain(
      "The database already has a table with this name",
    );
  });
});

describe("tables in a specification", () => {
  it("accepts a real foreign key in the same database and a logical one into another database", () => {
    const result = parse({
      "t-entry": entry,
      "t-users": users,
      "t-read": entryRead(),
    });
    expect(messages(result)).toEqual([]);
    expect(isLogicalReference(entryRead(), users)).toBe(true);
    expect(isLogicalReference(entryRead(), entry)).toBe(false);
  });

  it("needs a primary key, unique column names and a non-nullable key", () => {
    const result = parse({
      "t-a": {
        ...entry,
        columns: [
          { id: "c-kind", name: "kind", type: "text" },
          { id: "c-kind", name: "kind", type: "text" },
        ],
      },
      "t-b": {
        ...entry,
        name: "other",
        columns: [
          {
            id: "c-id",
            name: "id",
            type: "uuid",
            primaryKey: true,
            nullable: true,
          },
        ],
      },
    });
    expect(messages(result)).toEqual(
      expect.arrayContaining([
        "Column names must be unique in a table",
        "A table needs a primary key of at least one column",
        "A primary-key column cannot be nullable",
      ]),
    );
  });

  it("refuses an unknown database, a duplicate table name and a missing target", () => {
    const result = parse({
      "t-entry": entry,
      "t-copy": { ...entry },
      "t-ghost": { ...entry, name: "ghost", databaseId: "db-none" },
      "t-read": entryRead({
        foreignKeys: [
          {
            columnIds: ["c-entry_id"],
            targetTableId: "t-none",
            targetColumnIds: ["c-id"],
          },
        ],
      }),
    });
    expect(messages(result)).toEqual(
      expect.arrayContaining([
        "The database already has a table with this name",
        "Table names a database that does not exist",
        "Foreign key names a table that does not exist",
      ]),
    );
  });

  it("checks columns, the whole target key, column count and types of a foreign key", () => {
    const issues = (foreignKey: Table["foreignKeys"][number]) =>
      tableIssues("t-read", entryRead({ foreignKeys: [foreignKey] }), {
        databases: spec.databases,
        tables: { "t-entry": entry, "t-users": users, "t-pair": entryRead() },
      }).map(([, message]) => message);

    expect(
      issues({
        columnIds: ["c-nope"],
        targetTableId: "t-entry",
        targetColumnIds: ["c-id"],
      }),
    ).toContain("Foreign key names a column the table does not have");
    expect(
      issues({
        columnIds: ["c-entry_id"],
        targetTableId: "t-entry",
        targetColumnIds: ["c-kind"],
      }),
    ).toContain(
      "A foreign key must point at the whole primary key of its target, in order",
    );
    expect(
      issues({
        columnIds: ["c-entry_id"],
        targetTableId: "t-pair",
        targetColumnIds: ["c-entry_id", "c-user_id"],
      }),
    ).toContain(
      "A foreign key needs as many columns as the target's primary key",
    );
    expect(
      issues({
        columnIds: ["c-read_at"],
        targetTableId: "t-entry",
        targetColumnIds: ["c-id"],
      }),
    ).toContain(
      "A foreign-key column needs the type of the column it points at",
    );
  });

  it("allows no onDelete across databases and SetNull only on nullable columns", () => {
    const view = {
      databases: spec.databases,
      tables: { "t-entry": entry, "t-users": users },
    };
    const across = tableIssues(
      "t-read",
      entryRead({
        foreignKeys: [
          {
            columnIds: ["c-user_id"],
            targetTableId: "t-users",
            targetColumnIds: ["c-id"],
            onDelete: "Cascade",
          },
        ],
      }),
      view,
    );
    expect(across.map(([, message]) => message)).toContain(
      "A reference into another database is not enforced, so it has no onDelete",
    );

    const setNull = tableIssues(
      "t-read",
      entryRead({
        foreignKeys: [
          {
            columnIds: ["c-entry_id"],
            targetTableId: "t-entry",
            targetColumnIds: ["c-id"],
            onDelete: "SetNull",
          },
        ],
      }),
      view,
    );
    expect(setNull.map(([, message]) => message)).toContain(
      "SetNull needs nullable foreign-key columns",
    );
  });

  it("lets a table point at itself", () => {
    const tree: Table = {
      ...entry,
      name: "node",
      columns: [
        { id: "c-id", name: "id", type: "uuid", primaryKey: true },
        { id: "c-parent_id", name: "parent_id", type: "uuid", nullable: true },
      ],
      foreignKeys: [
        {
          columnIds: ["c-parent_id"],
          targetTableId: "t-node",
          targetColumnIds: ["c-id"],
          onDelete: "SetNull",
        },
      ],
    };
    expect(
      tableIssues("t-node", tree, { databases: spec.databases, tables: {} }),
    ).toEqual([]);
  });

  it("leaves a specification without tables as it was", () => {
    expect(ProjectSpecificationSchema.safeParse(spec).success).toBe(true);
  });
});

describe("table indexes", () => {
  const view = { databases: spec.databases, tables: {} };
  const indexIssues = (indexes: NonNullable<Table["indexes"]>) =>
    tableIssues("t-entry", { ...entry, indexes }, view).map(
      ([, message]) => message,
    );

  it("takes unique and ordered indexes, and a table that has none", () => {
    const indexes = [
      {
        name: "entry_kind_key",
        unique: true,
        columns: [{ columnId: "c-kind" }],
      },
      {
        unique: false,
        columns: [
          { columnId: "c-kind", direction: "desc" as const },
          { columnId: "c-id" },
        ],
      },
    ];
    expect(TableSchema.safeParse({ ...entry, indexes }).success).toBe(true);
    expect(TableSchema.safeParse(entry).success).toBe(true);
    expect(indexIssues(indexes)).toEqual([]);
    expect(tableIssues("t-entry", entry, view)).toEqual([]);
  });

  it("refuses an empty index, a bad direction and a bad name", () => {
    expect(
      TableSchema.safeParse({
        ...entry,
        indexes: [{ unique: true, columns: [] }],
      }).success,
    ).toBe(false);
    expect(
      TableSchema.safeParse({
        ...entry,
        indexes: [
          { unique: true, columns: [{ columnId: "c-kind", direction: "up" }] },
        ],
      }).success,
    ).toBe(false);
    expect(
      TableSchema.safeParse({
        ...entry,
        indexes: [
          { name: "by-kind", unique: true, columns: [{ columnId: "c-kind" }] },
        ],
      }).success,
    ).toBe(false);
  });

  it("names a missing column, a column twice, a duplicate index and a taken name", () => {
    expect(
      indexIssues([{ unique: true, columns: [{ columnId: "c-nope" }] }]),
    ).toContain("Index names a column the table does not have");
    expect(
      indexIssues([
        {
          unique: true,
          columns: [{ columnId: "c-kind" }, { columnId: "c-kind" }],
        },
      ]),
    ).toContain("An index names the same column twice");
    expect(
      indexIssues([
        { unique: true, columns: [{ columnId: "c-kind" }] },
        { unique: true, columns: [{ columnId: "c-kind", direction: "asc" }] },
      ]),
    ).toContain(
      "Another index has the same columns in the same order and the same uniqueness",
    );
    expect(
      indexIssues([
        { name: "same", unique: false, columns: [{ columnId: "c-kind" }] },
        { name: "same", unique: true, columns: [{ columnId: "c-id" }] },
      ]),
    ).toContain("Index names must be unique in a table");
  });

  it("keeps a unique and a plain index over the same columns apart", () => {
    expect(
      indexIssues([
        { unique: true, columns: [{ columnId: "c-kind" }] },
        { unique: false, columns: [{ columnId: "c-kind" }] },
      ]),
    ).toEqual([]);
  });

  it("reports an index problem under the table in a specification", () => {
    const result = parse({
      "t-entry": {
        ...entry,
        indexes: [{ unique: true, columns: [{ columnId: "c-nope" }] }],
      },
    });
    expect(messages(result)).toContain(
      "Index names a column the table does not have",
    );
  });
});

describe("column ids", () => {
  it("refuses a column without an id", () => {
    const columns = [{ name: "id", type: "uuid", primaryKey: true }];
    expect(TableSchema.safeParse({ ...users, columns }).success).toBe(false);
  });

  it("reports two columns that share an id", () => {
    const columns = [
      { id: "c-same", name: "id", type: "uuid" as const, primaryKey: true },
      { id: "c-same", name: "kind", type: "text" as const },
    ];
    expect(messages(parse({ "t-entry": { ...entry, columns } }))).toContain(
      "Column IDs must be unique in a table",
    );
  });

  it("reports a foreign key that names a column ID the table does not have", () => {
    const table = entryRead({
      foreignKeys: [
        {
          columnIds: ["c-nope"],
          targetTableId: "t-users",
          targetColumnIds: ["c-id"],
        },
      ],
    });
    expect(
      messages(parse({ "t-users": users, "t-entry": entry, "t-read": table })),
    ).toContain("Foreign key names a column the table does not have");
  });

  it("keeps every reference valid when a column is renamed, because only the name changes", () => {
    const renamed = {
      ...users,
      columns: [
        {
          id: "c-id",
          name: "user_key",
          type: "uuid" as const,
          primaryKey: true,
        },
      ],
    };
    expect(
      messages(
        parse({ "t-users": renamed, "t-entry": entry, "t-read": entryRead() }),
      ),
    ).toEqual([]);
  });

  it("reads columns by id", () => {
    expect(primaryKeyIdsOf(entryRead())).toEqual(["c-entry_id", "c-user_id"]);
    expect(findColumn(entry, "c-kind")?.name).toBe("kind");
    expect(findColumn(entry, "c-gone")).toBeUndefined();
    expect(resolveColumnName(entry, "c-kind")).toBe("kind");
    expect(resolveColumnName(entry, "c-gone")).toBe("c-gone");
    expect(listColumnNames(entry, ["c-kind", "c-id"])).toEqual(["kind", "id"]);
  });
});
