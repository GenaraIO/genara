import { describe, expect, it } from "bun:test";
import {
  COLLECTION_ISSUES,
  ENUM_ISSUES,
  CollectionSchema,
  DATABASE_KINDS,
  DatabaseSchema,
  ProjectSpecificationSchema,
  TABLE_ISSUES,
  collectionIssues,
  fieldPaths,
  resolveEngine,
  resolveKind,
  tableIssues,
  type Collection,
  type ProjectSpecification,
} from "@/types/index.js";

const spec: ProjectSpecification = {
  name: "Shop",
  slug: "shop",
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
  databases: {
    "db-cat": { name: "catalogdb", engine: "mongodb", validation: "strict" },
    "db-user": { name: "userdb" },
  },
  tables: {
    "t-users": {
      databaseId: "db-user",
      name: "users",
      columns: [{ id: "c-id", name: "id", type: "uuid", primaryKey: true }],
      foreignKeys: [],
    },
  },
};

const products: Collection = {
  databaseId: "db-cat",
  name: "products",
  timestamps: true,
  fields: [
    { name: "sku", type: "string", unique: true },
    {
      name: "ownerId",
      type: "uuid",
      reference: { kind: "table", targetId: "t-users" },
    },
    {
      name: "variants",
      type: "array",
      items: "object",
      fields: [{ name: "size", type: "string", enum: ["S", "M"] }],
    },
  ],
  indexes: [
    {
      name: "variants.size_1",
      keys: [{ field: "variants.size", direction: 1 }],
      kind: "normal",
    },
    {
      name: "createdAt_1",
      keys: [{ field: "createdAt", direction: 1 }],
      kind: "ttl",
      expireAfterSeconds: 60,
    },
  ],
};

const issuesOf = (
  collection: Collection,
  view: Parameters<typeof collectionIssues>[2] = {
    ...spec,
    collections: { "c-prod": products },
  },
) => collectionIssues("c-prod", collection, view).map(([, message]) => message);

describe("databases with an engine", () => {
  it("defaults to PostgreSQL and accepts MongoDB with a validation level", () => {
    expect(resolveEngine({})).toBe("postgresql");
    expect(resolveEngine({ engine: "mongodb" })).toBe("mongodb");
    expect(
      DatabaseSchema.safeParse({
        name: "catalogdb",
        engine: "mongodb",
        validation: "warn",
      }).success,
    ).toBe(true);
    expect(
      DatabaseSchema.safeParse({ name: "catalogdb", engine: "mysql" }).success,
    ).toBe(false);
  });

  it("refuses a table in a MongoDB database", () => {
    const table = {
      databaseId: "db-cat",
      name: "x",
      columns: [
        { id: "c-id", name: "id", type: "uuid" as const, primaryKey: true },
      ],
      foreignKeys: [],
    };
    expect(
      tableIssues("t-x", table, spec).map(([, message]) => message),
    ).toEqual([TABLE_ISSUES.documentDatabase]);
  });
});

describe("databases with a kind", () => {
  it("derives the kind from a legacy engine and prefers a stored kind", () => {
    expect(resolveKind({})).toBe("relational");
    expect(resolveKind({ engine: "postgresql" })).toBe("relational");
    expect(resolveKind({ engine: "mongodb" })).toBe("collection");
    expect(resolveKind({ kind: "vector", engine: "mongodb" })).toBe("vector");
    for (const kind of DATABASE_KINDS)
      expect(DatabaseSchema.safeParse({ name: "storedb", kind }).success).toBe(
        true,
      );
    expect(
      DatabaseSchema.safeParse({ name: "storedb", kind: "graph" }).success,
    ).toBe(false);
  });

  it("holds tables only when relational and collections only when a collection database", () => {
    const table = {
      databaseId: "db-k",
      name: "x",
      columns: [
        { id: "c-id", name: "id", type: "uuid" as const, primaryKey: true },
      ],
      foreignKeys: [],
    };
    const view = (
      kind: "relational" | "collection" | "keyvalue" | "vector",
    ) => ({ databases: { "db-k": { kind } }, collections: {}, tables: {} });
    expect(
      tableIssues("t-x", table, view("relational")).map(
        ([, message]) => message,
      ),
    ).toEqual([]);
    for (const kind of ["collection", "keyvalue", "vector"] as const) {
      expect(
        tableIssues("t-x", table, view(kind)).map(([, message]) => message),
      ).toEqual([TABLE_ISSUES.documentDatabase]);
    }
    const collection = { ...products, databaseId: "db-k" };
    expect(
      collectionIssues("c-x", collection, view("collection")).map(
        ([, message]) => message,
      ),
    ).not.toContain(COLLECTION_ISSUES.notDocumentDatabase);
    expect(
      collectionIssues("c-x", collection, view("keyvalue")).map(
        ([, message]) => message,
      ),
    ).toContain(COLLECTION_ISSUES.notDocumentDatabase);
  });
});

describe("collections", () => {
  it("accepts a well-formed collection inside the specification", () => {
    expect(issuesOf(products)).toEqual([]);
    expect(
      ProjectSpecificationSchema.safeParse({
        ...spec,
        collections: { "c-prod": products },
      }).success,
    ).toBe(true);
    expect(
      CollectionSchema.safeParse({ ...products, name: "Products" }).success,
    ).toBe(false);
    expect([...fieldPaths(products.fields).keys()]).toEqual([
      "sku",
      "ownerId",
      "variants",
      "variants.size",
    ]);
  });

  it("needs a MongoDB database and a free name", () => {
    expect(issuesOf({ ...products, databaseId: "db-gone" })).toContain(
      COLLECTION_ISSUES.databaseMissing,
    );
    expect(issuesOf({ ...products, databaseId: "db-user" })).toContain(
      COLLECTION_ISSUES.notDocumentDatabase,
    );
    const taken = {
      ...spec,
      collections: { "c-other": { databaseId: "db-cat", name: "products" } },
    };
    expect(issuesOf(products, taken)).toContain(COLLECTION_ISSUES.nameTaken);
  });

  it("checks field names, nesting and references", () => {
    const fields = [
      { name: "_id", type: "objectId" as const },
      {
        name: "a",
        type: "string" as const,
        fields: [{ name: "b", type: "string" as const }],
      },
      { name: "a", type: "string" as const },
      {
        name: "lost",
        type: "objectId" as const,
        reference: { kind: "collection" as const, targetId: "c-nope" },
      },
      {
        name: "wrong",
        type: "objectId" as const,
        reference: { kind: "table" as const, targetId: "t-users" },
      },
      {
        name: "self",
        type: "array" as const,
        items: "objectId" as const,
        reference: { kind: "collection" as const, targetId: "c-prod" },
      },
    ];
    expect(issuesOf({ ...products, fields, indexes: [] })).toEqual([
      COLLECTION_ISSUES.fieldReserved,
      COLLECTION_ISSUES.fieldsWithoutObject,
      COLLECTION_ISSUES.fieldDuplicate,
      COLLECTION_ISSUES.referenceMissing,
      COLLECTION_ISSUES.referenceType,
    ]);
    expect(
      issuesOf({ ...products, indexes: [] }, { databases: spec.databases }),
    ).toContain(COLLECTION_ISSUES.referenceMissing);
  });

  it("checks index fields, names, TTL and the single text index", () => {
    const indexes = [
      {
        name: "x",
        keys: [{ field: "nope", direction: 1 as const }],
        kind: "normal" as const,
      },
      {
        name: "x",
        keys: [{ field: "sku", direction: 1 as const }],
        kind: "ttl" as const,
        expireAfterSeconds: 5,
      },
      {
        name: "t1",
        keys: [{ field: "sku", direction: 1 as const }],
        kind: "text" as const,
      },
      {
        name: "t2",
        keys: [{ field: "_id", direction: 1 as const }],
        kind: "text" as const,
      },
      {
        name: "ttl",
        keys: [{ field: "updatedAt", direction: -1 as const }],
        kind: "ttl" as const,
      },
    ];
    expect(issuesOf({ ...products, indexes })).toEqual([
      COLLECTION_ISSUES.indexFieldMissing,
      COLLECTION_ISSUES.indexNameTaken,
      COLLECTION_ISSUES.ttlIndex,
      COLLECTION_ISSUES.ttlIndex,
      COLLECTION_ISSUES.textIndexTwice,
    ]);
    expect(
      issuesOf({
        ...products,
        timestamps: false,
        indexes: [products.indexes[1]!],
      }),
    ).toEqual([
      COLLECTION_ISSUES.indexFieldMissing,
      COLLECTION_ISSUES.ttlIndex,
    ]);
  });

  it("reports collection issues through the specification schema", () => {
    const result = ProjectSpecificationSchema.safeParse({
      ...spec,
      collections: { "c-prod": { ...products, databaseId: "db-user" } },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([
      "collections",
      "c-prod",
      "databaseId",
    ]);
  });
});

describe("a collection field that references an enum", () => {
  const members = (values: (string | number)[]) =>
    values.map((value, index) => ({ name: `m${index}`, value }));
  const enumView = {
    ...spec,
    enums: {
      "e-kind": {
        name: "Kind",
        kind: "string" as const,
        members: members(["a", "b"]),
      },
      "e-level": {
        name: "Level",
        kind: "number" as const,
        members: members([1, 2]),
      },
    },
    collections: { "c-prod": products },
  };
  const withField = (field: Collection["fields"][number]) =>
    issuesOf({ ...products, fields: [field], indexes: [] }, enumView);

  it("accepts a matching type, a subset and a nested field", () => {
    expect(
      withField({
        name: "kind",
        type: "string",
        enumId: "e-kind",
        enumValues: ["a"],
      }),
    ).toEqual([]);
    expect(
      withField({ name: "level", type: "number", enumId: "e-level" }),
    ).toEqual([]);
    expect(
      withField({
        name: "kinds",
        type: "array",
        items: "string",
        enumId: "e-kind",
      }),
    ).toEqual([]);
    expect(
      withField({
        name: "v",
        type: "array",
        items: "object",
        fields: [{ name: "k", type: "string", enumId: "e-kind" }],
      }),
    ).toEqual([]);
  });

  it("reports a missing enum, a foreign value, a repeat and enumValues alone", () => {
    expect(withField({ name: "k", type: "string", enumId: "e-x" })).toEqual([
      ENUM_ISSUES.enumMissing,
    ]);
    expect(
      withField({
        name: "k",
        type: "string",
        enumId: "e-kind",
        enumValues: ["z"],
      }),
    ).toEqual([ENUM_ISSUES.valueNotMember]);
    expect(
      withField({
        name: "k",
        type: "string",
        enumId: "e-kind",
        enumValues: ["a", "a"],
      }),
    ).toEqual([ENUM_ISSUES.valueTaken]);
    expect(withField({ name: "k", type: "string", enumValues: ["a"] })).toEqual(
      [ENUM_ISSUES.valuesWithoutEnum],
    );
  });

  it("needs string for a string enum and number for a number enum", () => {
    expect(withField({ name: "k", type: "number", enumId: "e-kind" })).toEqual([
      COLLECTION_ISSUES.enumType,
    ]);
    expect(withField({ name: "k", type: "string", enumId: "e-level" })).toEqual(
      [COLLECTION_ISSUES.enumType],
    );
  });

  it("refuses an enumId together with plain enum values", () => {
    expect(
      withField({ name: "k", type: "string", enumId: "e-kind", enum: ["a"] }),
    ).toEqual([COLLECTION_ISSUES.enumTwice]);
  });

  it("reports the path below the field through the specification schema", () => {
    const result = ProjectSpecificationSchema.safeParse({
      ...enumView,
      collections: {
        "c-prod": {
          ...products,
          fields: [{ name: "k", type: "string", enumId: "e-x" }],
          indexes: [],
        },
      },
    });
    expect(result.error?.issues[0]?.path).toEqual([
      "collections",
      "c-prod",
      "fields",
      "0",
      "enumId",
    ]);
  });
});
