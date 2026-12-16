import { describe, expect, it } from "bun:test";
import {
  ProjectSpecificationSchema,
  RelationSchema,
  relationIssues,
  type ProjectSpecification,
  type Relation,
} from "@/types/index.js";

const spec: ProjectSpecification = {
  name: "Billing",
  slug: "billing",
  variables: {},
  dataTypes: {
    "dt-string": { name: "STRING", isPredefined: true },
    "dt-customer": { name: "Customer", isPredefined: false },
    "dt-invoice": { name: "Invoice", isPredefined: false },
  },
  derivations: {},
  fields: {
    "f-1": {
      name: "number",
      parentDataTypeId: "dt-invoice",
      dataTypeId: "dt-string",
      isRequired: true,
    },
  },
  services: {
    "svc-1": { name: "billing-api" },
  } as ProjectSpecification["services"],
  events: {},
  endpoints: {},
  workflows: {},
  processes: {},
  accessControlAllowList: {},
  variableServiceAssociations: {},
  endpointResponseDataTypeAssociations: {},
};

const relation = (overrides: Partial<Relation> = {}): Relation => ({
  serviceId: "svc-1",
  from: { dataTypeId: "dt-customer", fieldName: "invoices" },
  to: { dataTypeId: "dt-invoice", fieldName: "customer" },
  cardinality: "one-to-many",
  ...overrides,
});

const parse = (...relations: Relation[]) =>
  ProjectSpecificationSchema.safeParse({
    ...spec,
    relations: Object.fromEntries(
      relations.map((entry, index) => [`rel-${index}`, entry]),
    ),
  });

describe("RelationSchema", () => {
  it("takes a one-to-many relation with an onDelete action", () => {
    expect(
      RelationSchema.parse(relation({ onDelete: "Cascade" })).onDelete,
    ).toBe("Cascade");
  });

  it("refuses an unknown cardinality, SetDefault and a field name that is no identifier", () => {
    expect(
      RelationSchema.safeParse({ ...relation(), cardinality: "many-to-one" })
        .success,
    ).toBe(false);
    expect(
      RelationSchema.safeParse({ ...relation(), onDelete: "SetDefault" })
        .success,
    ).toBe(false);
    expect(
      RelationSchema.safeParse({
        ...relation(),
        to: { dataTypeId: "dt-invoice", fieldName: "the customer" },
      }).success,
    ).toBe(false);
  });
});

describe("relations in the specification", () => {
  it("parses a specification with valid relations, a self-relation included", () => {
    const self = relation({
      from: { dataTypeId: "dt-customer", fieldName: "referrals" },
      to: {
        dataTypeId: "dt-customer",
        fieldName: "referredBy",
        optional: true,
      },
      onDelete: "SetNull",
    });
    const result = parse(relation(), self);
    expect(result.success).toBe(true);
    expect(Object.keys(result.data?.relations ?? {})).toEqual([
      "rel-0",
      "rel-1",
    ]);
  });

  it("reports every cross-reference problem under the relation's path", () => {
    const result = parse(
      relation({
        serviceId: "svc-gone",
        from: { dataTypeId: "dt-gone", fieldName: "x" },
        to: { dataTypeId: "dt-string", fieldName: "y" },
      }),
      relation({ to: { dataTypeId: "dt-invoice", fieldName: "number" } }),
    );
    expect(result.success).toBe(false);
    expect(
      result.error?.issues.map((issue) => [
        issue.path.join("."),
        issue.message,
      ]),
    ).toEqual([
      [
        "relations.rel-0.serviceId",
        "Relation names a service that does not exist",
      ],
      [
        "relations.rel-0.from.dataTypeId",
        "Relation names a data type that does not exist",
      ],
      [
        "relations.rel-0.to.dataTypeId",
        "A predefined data type cannot take part in a relation",
      ],
      [
        "relations.rel-1.to.fieldName",
        "The data type already has a field with this name",
      ],
    ]);
  });

  it("checks the rules that come from the foreign key", () => {
    const sameName = relation({
      from: { dataTypeId: "dt-customer", fieldName: "link" },
      to: { dataTypeId: "dt-customer", fieldName: "link" },
    });
    expect(
      relationIssues(sameName, spec).map(([, message]) => message),
    ).toEqual(["Both ends of a self-relation need different field names"]);
    expect(relationIssues(relation({ onDelete: "SetNull" }), spec)).toEqual([
      [
        ["onDelete"],
        "SetNull needs an optional foreign key: mark the `to` end optional",
      ],
    ]);
    expect(
      relationIssues(
        relation({ cardinality: "many-to-many", onDelete: "Cascade" }),
        spec,
      ),
    ).toEqual([
      [
        ["onDelete"],
        "A many-to-many relation has no foreign key to delete through",
      ],
    ]);
  });
});
