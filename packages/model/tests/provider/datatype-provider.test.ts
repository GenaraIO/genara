import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI, ParameterLocation } from "@/index.js";
import {
  freshAPI,
  mkDataType,
  mkField,
  mkEndpoint,
  mkFunction,
} from "./test-helpers.js";

describe("DataTypeProvider", () => {
  let api: ProjectSpecificationAPI;
  const DT = "dt-1";

  beforeEach(() => {
    api = freshAPI();
    api.dataTypeProvider.add(mkDataType("UserDTO"), DT);
  });

  it("adds and retrieves a data type", () => {
    expect(api.dataTypeProvider.get(DT).name).toBe("UserDTO");
  });

  it("list returns all data types", () => {
    api.dataTypeProvider.add(mkDataType("OrderDTO"), "dt-2");
    expect(Object.keys(api.dataTypeProvider.list())).toHaveLength(2);
  });

  it("set updates a data type", () => {
    api.dataTypeProvider.set(DT, mkDataType("UpdatedDTO"));
    expect(api.dataTypeProvider.get(DT).name).toBe("UpdatedDTO");
  });

  it("exists returns true for an existing data type", () => {
    expect(api.dataTypeProvider.exists(DT)).toBe(true);
  });

  it("exists returns false for a missing data type", () => {
    expect(api.dataTypeProvider.exists("nope")).toBe(false);
  });

  it("findPredefined returns only predefined types", () => {
    api.dataTypeProvider.add(mkDataType("string", true), "dt-prim");
    const result = api.dataTypeProvider.findPredefined();
    expect(Object.keys(result)).toContain("dt-prim");
    expect(Object.keys(result)).not.toContain(DT);
  });

  it("findComplex returns only non-predefined types", () => {
    api.dataTypeProvider.add(mkDataType("string", true), "dt-prim");
    const result = api.dataTypeProvider.findComplex();
    expect(Object.keys(result)).toContain(DT);
    expect(Object.keys(result)).not.toContain("dt-prim");
  });

  it("findByName returns partial matches", () => {
    api.dataTypeProvider.add(mkDataType("OrderDTO"), "dt-2");
    expect(Object.keys(api.dataTypeProvider.findByName("dto"))).toHaveLength(2);
    expect(Object.keys(api.dataTypeProvider.findByName("user"))).toHaveLength(
      1,
    );
  });

  it("canDelete returns false for predefined types", () => {
    api.dataTypeProvider.add(mkDataType("string", true), "dt-prim");
    expect(api.dataTypeProvider.canDelete("dt-prim").canDelete).toBe(false);
  });

  it("canDelete returns true when there are no references", () => {
    expect(api.dataTypeProvider.canDelete(DT).canDelete).toBe(true);
  });

  it("delete removes a data type", () => {
    api.dataTypeProvider.delete(DT);
    expect(api.dataTypeProvider.exists(DT)).toBe(false);
  });

  it("delete throws for predefined types", () => {
    api.dataTypeProvider.add(mkDataType("string", true), "dt-prim");
    expect(() => api.dataTypeProvider.delete("dt-prim")).toThrow();
  });

  it("addDerivation and findBaseDataTypesByDataType", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    const bases = api.dataTypeProvider.findBaseDataTypesByDataType(DT);
    expect(Object.keys(bases)).toContain("dt-base");
  });

  it("addDerivation and findDerivedDataTypesByDataType", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    const derived =
      api.dataTypeProvider.findDerivedDataTypesByDataType("dt-base");
    expect(Object.keys(derived)).toContain(DT);
  });

  it("addDerivation throws on circular derivation", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    expect(() => api.dataTypeProvider.addDerivation("dt-base", DT)).toThrow();
  });

  it("canDerive returns false for circular derivation", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    expect(api.dataTypeProvider.canDerive("dt-base", DT)).toBe(false);
  });

  it("canDerive returns true for valid derivation", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    expect(api.dataTypeProvider.canDerive(DT, "dt-base")).toBe(true);
  });

  it("removeDerivation removes the relationship", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    api.dataTypeProvider.removeDerivation(DT, "dt-base");
    const bases = api.dataTypeProvider.findBaseDataTypesByDataType(DT);
    expect(Object.keys(bases)).not.toContain("dt-base");
  });

  it("count is correct", () => {
    expect(api.dataTypeProvider.count()).toBe(1);
  });

  it("throws when getting a non-existent data type", () => {
    expect(() => api.dataTypeProvider.get("nope")).toThrow();
  });

  it("throws when adding a duplicate data type ID", () => {
    expect(() => api.dataTypeProvider.add(mkDataType("Dup"), DT)).toThrow();
  });

  it("findDataTypeByDataType finds types that reference a data type via fields", () => {
    api.dataTypeProvider.add(mkDataType("ParentDTO"), "dt-parent");
    api.fieldProvider.add(mkField("userField", "dt-parent", DT));
    const result = api.dataTypeProvider.findDataTypeByDataType(DT);
    expect(Object.keys(result)).toContain("dt-parent");
  });

  it("findCircularDerivation returns true for self-derivation", () => {
    expect(api.dataTypeProvider.findCircularDerivation(DT, DT)).toBe(true);
  });

  it("findCircularDerivation returns false when no circular relationship exists", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    expect(api.dataTypeProvider.findCircularDerivation(DT, "dt-base")).toBe(
      false,
    );
  });

  it("findCircularDerivation returns true when chain would become circular", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-base");
    expect(api.dataTypeProvider.findCircularDerivation("dt-base", DT)).toBe(
      true,
    );
  });

  // Regressions for F-LIB-07 (2026-08-09). The old counter guard (`maxIterations = number of dataTypes`)
  // threw once the traversal had touched every node, so it hit small, healthy projects.
  // The three cases below failed before the guard was removed. `bun test` was still green and only printed `console.warn` lines.
  it("findCircularDerivation works on an empty project (F-LIB-07)", () => {
    const empty = freshAPI();
    expect(empty.dataTypeProvider.findCircularDerivation("a", "b")).toBe(false);
    expect(empty.dataTypeProvider.canDerive("a", "b")).toBe(true);
  });

  it("the first derivation of a fresh project succeeds (F-LIB-07)", () => {
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    expect(() =>
      api.dataTypeProvider.addDerivation(DT, "dt-base"),
    ).not.toThrow();
    expect(
      Object.keys(api.dataTypeProvider.findBaseDataTypesByDataType(DT)),
    ).toContain("dt-base");
  });

  it("a full chain through every data type is not mistaken for a cycle (F-LIB-07)", () => {
    api.dataTypeProvider.add(mkDataType("MidDTO"), "dt-mid");
    api.dataTypeProvider.add(mkDataType("BaseDTO"), "dt-base");
    api.dataTypeProvider.addDerivation(DT, "dt-mid");
    api.dataTypeProvider.addDerivation("dt-mid", "dt-base");
    expect(
      api.dataTypeProvider.findCircularDerivation("dt-new", "dt-base"),
    ).toBe(false);
    expect(
      Object.keys(api.dataTypeProvider.findBaseDataTypesByDataType(DT)),
    ).toEqual(expect.arrayContaining(["dt-mid", "dt-base"]));
    expect(
      Object.keys(
        api.dataTypeProvider.findDerivedDataTypesByDataType("dt-base"),
      ),
    ).toEqual(expect.arrayContaining(["dt-mid", DT]));
  });

  it("findByEndpoint returns data types used as request type of an endpoint", () => {
    api.dataTypeProvider.add(mkDataType("RequestDTO"), "dt-req");
    api.endpointProvider.add("ep-1", {
      ...mkEndpoint("getUser", "svc-1"),
      bodyDatatypeId: "dt-req",
    });
    const result = api.dataTypeProvider.findByEndpoint("ep-1");
    expect(Object.keys(result)).toContain("dt-req");
  });

  it("findByEndpoint includes response data types from associations", () => {
    api.dataTypeProvider.add(mkDataType("ResponseDTO"), "dt-resp");
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    api.project.endpointResponseDataTypeAssociations["assoc-1"] = {
      id: "assoc-1",
      httpStatusCode: 200,
      endpointId: "ep-1",
      dataTypeId: "dt-resp",
    };
    const result = api.dataTypeProvider.findByEndpoint("ep-1");
    expect(Object.keys(result)).toContain("dt-resp");
  });

  it("findByService returns data types used by a service's endpoints", () => {
    api.dataTypeProvider.add(mkDataType("RequestDTO"), "dt-req");
    api.endpointProvider.add("ep-1", {
      ...mkEndpoint("getUser", "svc-1"),
      bodyDatatypeId: "dt-req",
    });
    const result = api.dataTypeProvider.findByService("svc-1");
    expect(Object.keys(result)).toContain("dt-req");
  });

  it("findByFunction returns the types a function takes and returns, and canDelete keeps them", () => {
    api.dataTypeProvider.add(mkDataType("RequestDTO"), "dt-req");
    api.dataTypeProvider.add(mkDataType("ResultDTO"), "dt-out");
    api.functionProvider.add("fn-1", { ...mkFunction("handleUser", "svc-1"), inputDataTypeId: "dt-req", outputDataTypeId: "dt-out" });
    expect(Object.keys(api.dataTypeProvider.findByFunction("fn-1")).sort()).toEqual(["dt-out", "dt-req"]);
    const check = api.dataTypeProvider.canDelete("dt-req");
    expect(check.canDelete).toBe(false);
    expect(Object.keys(check.functionRefs)).toEqual(["fn-1"]);
  });

  it("findParameterDataTypeByEndpoint resolves the datatype at a location", () => {
    api.dataTypeProvider.add(mkDataType("BodyDTO"), "dt-body");
    api.endpointProvider.add("ep-1", {
      ...mkEndpoint("getUser", "svc-1"),
      bodyDatatypeId: "dt-body",
    });
    const result = api.dataTypeProvider.findParameterDataTypeByEndpoint(
      "ep-1",
      ParameterLocation.Body,
    );
    expect(result?.name).toBe("BodyDTO");
  });

  it("findParameterDataTypeByEndpoint returns undefined when the location is unset", () => {
    api.endpointProvider.add("ep-1", mkEndpoint("getUser", "svc-1"));
    expect(
      api.dataTypeProvider.findParameterDataTypeByEndpoint(
        "ep-1",
        ParameterLocation.Body,
      ),
    ).toBeUndefined();
  });

  it("findParameterDataTypeByEndpoint throws when the configured datatype is missing", () => {
    api.endpointProvider.add("ep-1", {
      ...mkEndpoint("getUser", "svc-1"),
      bodyDatatypeId: "dt-ghost",
    });
    expect(() =>
      api.dataTypeProvider.findParameterDataTypeByEndpoint(
        "ep-1",
        ParameterLocation.Body,
      ),
    ).toThrow();
  });

  it("findParameterDataTypeByEndpoint throws for a missing endpoint", () => {
    expect(() =>
      api.dataTypeProvider.findParameterDataTypeByEndpoint(
        "ghost",
        ParameterLocation.Body,
      ),
    ).toThrow();
  });
});
