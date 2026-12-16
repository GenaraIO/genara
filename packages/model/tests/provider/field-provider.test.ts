import { describe, it, expect, beforeEach } from "bun:test";
import { ProjectSpecificationAPI } from "@/index.js";
import { freshAPI, mkDataType, mkField } from "./test-helpers.js";

describe("FieldProvider", () => {
  let api: ProjectSpecificationAPI;
  const DT = "dt-1";

  beforeEach(() => {
    api = freshAPI();
    api.project.dataTypes[DT] = mkDataType("UserDTO");
  });

  it("adds and retrieves a field", () => {
    const id = api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(api.fieldProvider.get(id).name).toBe("email");
  });

  it("findByDataTypeId returns fields for a data type", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    api.fieldProvider.add(mkField("age", DT, "dt-int"));
    expect(Object.keys(api.fieldProvider.findByDataTypeId(DT))).toHaveLength(2);
  });

  it("findByDataTypeId returns empty for unrelated data type", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(
      Object.keys(api.fieldProvider.findByDataTypeId("other-dt")),
    ).toHaveLength(0);
  });

  it("exists returns true for an existing field", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(api.fieldProvider.exists(DT, "email")).toBe(true);
  });

  it("exists returns false for a missing field", () => {
    expect(api.fieldProvider.exists(DT, "nope")).toBe(false);
  });

  it("isFieldNameUnique returns false for an existing field name", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(api.fieldProvider.isFieldNameUnique(DT, "email")).toBe(false);
  });

  it("isFieldNameUnique returns true for a new field name", () => {
    expect(api.fieldProvider.isFieldNameUnique(DT, "newField")).toBe(true);
  });

  it("delete removes a field", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    api.fieldProvider.delete(DT, "email");
    expect(api.fieldProvider.exists(DT, "email")).toBe(false);
  });

  it("deleteById removes a field by ID", () => {
    const id = api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(api.fieldProvider.deleteById(id)).toBe(true);
  });

  it("deleteById returns false for non-existent ID", () => {
    expect(api.fieldProvider.deleteById("nope")).toBe(false);
  });

  it("count returns number of fields for a data type", () => {
    expect(api.fieldProvider.count(DT)).toBe(0);
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(api.fieldProvider.count(DT)).toBe(1);
  });

  it("throws when adding a duplicate field name", () => {
    api.fieldProvider.add(mkField("email", DT, "dt-string"));
    expect(() =>
      api.fieldProvider.add(mkField("email", DT, "dt-other")),
    ).toThrow();
  });

  it("throws when getting a non-existent field", () => {
    expect(() => api.fieldProvider.get("nope")).toThrow();
  });
});
