import { describe, it, expect } from "bun:test";
import {
  FieldSchema,
  ProjectSpecificationSchema,
  RuleSetSchema,
  SPEC_VERSION,
} from "@/types/index.js";

const ruleSet = {
  name: "  Email address ",
  fieldType: "String",
  constraints: { format: "email" as const, maxLength: 255 },
};

describe("RuleSetSchema", () => {
  it("parses a set and trims its name", () => {
    const parsed = RuleSetSchema.parse({
      ...ruleSet,
      suggestFor: ["email", "mail"],
    });
    expect(parsed.name).toBe("Email address");
    expect(parsed.constraints).toEqual({ format: "email", maxLength: 255 });
    expect(parsed.suggestFor).toEqual(["email", "mail"]);
  });

  it("rejects an empty name, a missing field type and invalid rules", () => {
    expect(() => RuleSetSchema.parse({ ...ruleSet, name: "  " })).toThrow();
    expect(() => RuleSetSchema.parse({ ...ruleSet, fieldType: "" })).toThrow();
    expect(() =>
      RuleSetSchema.parse({
        ...ruleSet,
        constraints: { minLength: 5, maxLength: 1 },
      }),
    ).toThrow();
  });

  it("limits the suggested names", () => {
    expect(() =>
      RuleSetSchema.parse({ ...ruleSet, suggestFor: [""] }),
    ).toThrow();
    expect(() =>
      RuleSetSchema.parse({
        ...ruleSet,
        suggestFor: Array.from({ length: 21 }, (_, i) => `n${i}`),
      }),
    ).toThrow();
  });
});

describe("rule sets in the specification", () => {
  it("keeps a field's rule set and the root's sets", () => {
    const field = {
      name: "email",
      parentDataTypeId: "dt-1",
      isRequired: true,
      dataTypeId: "STRING",
      ruleSetId: "rs-1",
    };
    expect(FieldSchema.parse(field).ruleSetId).toBe("rs-1");
    expect(() =>
      FieldSchema.parse({ ...field, ruleSetId: "bad id" }),
    ).toThrow();

    const spec = ProjectSpecificationSchema.parse({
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
      ruleSets: { "rs-1": ruleSet },
    });
    expect(spec.ruleSets?.["rs-1"]?.name).toBe("Email address");
  });

  it("names the schema version that added them", () => {
    expect(
      SPEC_VERSION.localeCompare("9.23.0", undefined, { numeric: true }),
    ).toBeGreaterThanOrEqual(0);
  });
});
